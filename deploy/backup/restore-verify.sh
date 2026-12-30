#!/usr/bin/env bash
# Проверка восстановления: берёт последнюю (или указанную) копию базы,
# поднимает ОДНОРАЗОВЫЙ контейнер Postgres, восстанавливает дамп и сверяет
# контрольные цифры. Боевую базу не трогает. ЧЕРНОВИК: не запускался; в
# первую очередь отладить на тестовом стенде (этап 1 плана).
#
#   restore-verify.sh                  последняя копия из хранилища
#   restore-verify.sh /путь/db-…tar.enc копия из файла
#
# Код возврата 0 — проверка пройдена; иначе 1. Запускать по расписанию
# (раз в неделю) и после любого изменения схемы резервного копирования.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
load_env
: "${SUPABASE_POSTGRES_IMAGE:?Задайте SUPABASE_POSTGRES_IMAGE (образ той же версии, что в боевом стеке)}"

umask 077
mkdir -p "$LOCAL_DIR"
work="$(mktemp -d "$LOCAL_DIR/verify.XXXXXX")"
cname="gm-restore-verify-$$"
cleanup() { docker rm -f "$cname" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

# 1. Берём копию
src="${1:-}"
if [ -z "$src" ]; then
  latest="$(rclone_run lsf "$RCLONE_REMOTE_PATH/db/" --files-only | grep -E '^db-.*\.tar\.enc$' | sort | tail -1)"
  [ -n "$latest" ] || { log "В хранилище нет копий базы"; ping_health /fail; exit 1; }
  log "Скачиваю $latest"
  rclone_run copy "$RCLONE_REMOTE_PATH/db/" "$work/dl" --include "$latest" --include "$latest.sha256"
  src="$work/dl/$latest"
  ( cd "$work/dl" && sha256sum -c "$latest.sha256" ) || { log "Хеш архива не совпал"; ping_health /fail; exit 1; }
fi

# 2. Расшифровываем и распаковываем
mkdir -p "$work/x"
decrypt < "$src" | tar -C "$work/x" -xf -
for f in database.dump manifest.before manifest.after; do
  [ -s "$work/x/$f" ] || { log "В архиве нет $f"; ping_health /fail; exit 1; }
done

# 3. Поднимаем чистую базу той же версии
POSTGRES_TMP_PASSWORD="$(openssl rand -hex 16)"
log "Запуск одноразовой базы ($SUPABASE_POSTGRES_IMAGE)"
docker run -d --name "$cname" -e POSTGRES_PASSWORD="$POSTGRES_TMP_PASSWORD" \
  "$SUPABASE_POSTGRES_IMAGE" >/dev/null
for _ in $(seq 1 60); do
  docker exec "$cname" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1 && break
  sleep 2
done
docker exec "$cname" pg_isready -U postgres -h 127.0.0.1 >/dev/null || { log "База не поднялась"; ping_health /fail; exit 1; }

# 4. Восстанавливаем. Часть сообщений pg_restore о «уже существует» ожидаема
# (роли и схемы создаёт сам образ), поэтому код возврата не критичен:
# решает сверка цифр ниже, а число ошибок попадает в журнал.
log "Восстановление"
docker exec -i "$cname" pg_restore -U supabase_admin -d postgres --clean --if-exists --no-owner \
  < "$work/x/database.dump" > "$work/restore.log" 2>&1 || true
errors="$(grep -c 'error:' "$work/restore.log" || true)"
log "Сообщений об ошибках при восстановлении: $errors (часть ожидаема, смотрите журнал при сбое)"

# 5. Сверка цифр
docker exec -i "$cname" psql -U supabase_admin -d postgres -At -F'|' -v ON_ERROR_STOP=1 \
  < "$HERE/../sql/manifest.sql" > "$work/manifest.restored"

status=0
while IFS='|' read -r key restored; do
  b="$(awk -F'|' -v k="$key" '$1==k{print $2}' "$work/x/manifest.before")"
  a="$(awk -F'|' -v k="$key" '$1==k{print $2}' "$work/x/manifest.after")"
  if [ -z "$b" ] || [ -z "$a" ]; then
    log "НЕТ в исходных цифрах: $key"; status=1; continue
  fi
  lo="$b"; hi="$a"; [ "$a" -lt "$b" ] && { lo="$a"; hi="$b"; }
  if [ "$restored" -ge "$lo" ] && [ "$restored" -le "$hi" ]; then
    log "ok   $key: $restored (было $b..$a)"
  else
    log "FAIL $key: восстановлено $restored, ожидалось $lo..$hi"; status=1
  fi
done < "$work/manifest.restored"

# Все ключи исходных цифр должны быть найдены после восстановления.
while IFS='|' read -r key _; do
  grep -q "^$key|" "$work/manifest.restored" || { log "FAIL нет после восстановления: $key"; status=1; }
done < "$work/x/manifest.before"

if [ "$status" -eq 0 ]; then
  log "ПРОВЕРКА ВОССТАНОВЛЕНИЯ ПРОЙДЕНА"
  date -u +%Y-%m-%dT%H:%M:%SZ > "$LOCAL_DIR/last-restore-test.ok"
  ping_health ""
else
  log "ПРОВЕРКА ВОССТАНОВЛЕНИЯ НЕ ПРОЙДЕНА. Журнал pg_restore (последние строки):"
  tail -n 20 "$work/restore.log" >&2 || true
  ping_health /fail
fi
exit "$status"
