#!/usr/bin/env bash
# Резервная копия Gastromania. ЧЕРНОВИК, не запускался на реальной базе.
#
#   backup.sh db     только база (каждые 6 часов): дамп + роли + контрольные цифры
#   backup.sh full   база + файлы Storage + конфигурация (раз в сутки)
#
# Все архивы шифруются (AES-256, парольная фраза в BACKUP_PASSPHRASE_FILE) и
# уходят в S3-совместимое хранилище. Секретов в логах нет.
#
# Что внутри архива базы (db-<время>.tar.enc):
#   database.dump     pg_dump -Fc всей базы (формат custom, для pg_restore)
#   globals.sql       роли (pg_dumpall --globals-only)
#   manifest.before   контрольные цифры ДО дампа
#   manifest.after    контрольные цифры ПОСЛЕ дампа
#   (до/после нужны, потому что база живая: проверка восстановления
#    допускает значение между ними)
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
load_env

mode="${1:-}"
case "$mode" in db|full) ;; *) echo "Использование: $0 db|full" >&2; exit 2;; esac

ts="$(date -u +%Y%m%dT%H%M%SZ)"
umask 077
mkdir -p "$LOCAL_DIR"
work="$(mktemp -d "$LOCAL_DIR/work.XXXXXX")"
cleanup() { rm -rf "$work"; }
fail() { log "ОШИБКА: резервная копия ($mode) не создана"; ping_health /fail; cleanup; exit 1; }
trap fail ERR
trap cleanup EXIT

# ---------- база ----------
log "Контрольные цифры (до)"
manifest > "$work/manifest.before"

log "Дамп базы $DB_NAME"
docker exec -i "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$work/database.dump"
docker exec -i "$DB_CONTAINER" pg_dumpall -U "$DB_USER" --globals-only > "$work/globals.sql"

log "Контрольные цифры (после)"
manifest > "$work/manifest.after"

# Дамп должен читаться: pg_restore -l разбирает оглавление без восстановления.
entries="$(docker exec -i "$DB_CONTAINER" pg_restore -l < "$work/database.dump" | grep -vc '^;' || true)"
[ "${entries:-0}" -gt 50 ] || { log "Оглавление дампа подозрительно мало записей: ${entries:-0}"; false; }

log "Шифрование и упаковка базы"
tar -C "$work" -cf - database.dump globals.sql manifest.before manifest.after \
  | encrypt > "$LOCAL_DIR/db-$ts.tar.enc"
( cd "$LOCAL_DIR" && sha256sum "db-$ts.tar.enc" > "db-$ts.tar.enc.sha256" )

# ---------- файлы и конфигурация ----------
if [ "$mode" = "full" ]; then
  if [ -n "${STORAGE_DIR:-}" ] && [ -d "$STORAGE_DIR" ]; then
    log "Архив файлов Storage"
    tar -C "$(dirname "$STORAGE_DIR")" -czf - "$(basename "$STORAGE_DIR")" \
      | encrypt > "$LOCAL_DIR/storage-$ts.tar.gz.enc"
    # Число файлов рядом с архивом: сверяется при проверке восстановления.
    find "$STORAGE_DIR" -type f | wc -l | tr -d ' ' > "$LOCAL_DIR/storage-$ts.count"
    ( cd "$LOCAL_DIR" && sha256sum "storage-$ts.tar.gz.enc" > "storage-$ts.tar.gz.enc.sha256" )
  else
    log "STORAGE_DIR не задан или не найден: файлы Storage пропущены (S3-бэкенд? см. docs)"
  fi

  log "Архив конфигурации (содержит секреты, шифруется)"
  # shellcheck disable=SC2086
  tar -czf - ${CONFIG_PATHS:-} 2>/dev/null | encrypt > "$LOCAL_DIR/config-$ts.tar.gz.enc"
  ( cd "$LOCAL_DIR" && sha256sum "config-$ts.tar.gz.enc" > "config-$ts.tar.gz.enc.sha256" )
fi

# ---------- выгрузка и сроки хранения ----------
log "Выгрузка в хранилище"
rclone_run copy --include "*-$ts.*" "$LOCAL_DIR" "$RCLONE_REMOTE_PATH/$mode/" \
  --checksum --s3-no-check-bucket

# Выгруженное сверяем по размеру и хешу с локальным.
rclone_run check --one-way --include "*-$ts.*" "$LOCAL_DIR" "$RCLONE_REMOTE_PATH/$mode/" --size-only

retention="$DB_RETENTION_DAYS"; [ "$mode" = "full" ] && retention="${FULL_RETENTION_DAYS:-60}"
log "Удаление копий старше ${retention} дн. в $mode/"
rclone_run delete --min-age "${retention}d" "$RCLONE_REMOTE_PATH/$mode/"

# Локальные копии держим недолго: основное хранилище — внешнее.
find "$LOCAL_DIR" -maxdepth 1 -type f \( -name "db-*" -o -name "storage-*" -o -name "config-*" \) \
  -mtime "+${LOCAL_KEEP_DAYS:-3}" -delete

log "Готово: $mode $ts"
ping_health ""
