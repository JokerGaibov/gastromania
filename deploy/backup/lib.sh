#!/usr/bin/env bash
# Общие функции резервного копирования. Подключается через `source`.
# ЧЕРНОВИК: не запускался на реальной базе (см. docs/yandex-cloud-migration.md).

load_env() {
  local here env_file
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  env_file="${BACKUP_ENV_FILE:-$here/../env/backup.env}"
  [ -f "$env_file" ] || { echo "Нет файла настроек $env_file" >&2; exit 2; }
  set -a; . "$env_file"; set +a
  : "${DB_CONTAINER:?}" "${DB_NAME:?}" "${DB_USER:?}" "${LOCAL_DIR:?}"
  : "${BACKUP_PASSPHRASE_FILE:?}" "${RCLONE_REMOTE_PATH:?}" "${RCLONE_IMAGE:?}"
  [ -f "$BACKUP_PASSPHRASE_FILE" ] || { echo "Нет файла с парольной фразой $BACKUP_PASSPHRASE_FILE" >&2; exit 2; }
  BACKUP_HERE="$here"
}

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

# Запуск rclone в контейнере: на сервере не нужно ничего устанавливать, а
# хранилище — любое S3-совместимое (настройка только переменными RCLONE_*).
rclone_run() {
  local args=() name
  while IFS='=' read -r name _; do
    case "$name" in RCLONE_CONFIG_*) args+=(-e "$name");; esac
  done < <(env)
  docker run --rm --user "$(id -u):$(id -g)" "${args[@]}" -v "$LOCAL_DIR:$LOCAL_DIR" "$RCLONE_IMAGE" "$@"
}

encrypt() { # stdin -> stdout
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE"
}
decrypt() {
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$BACKUP_PASSPHRASE_FILE"
}

psql_db() { docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -F'|' -v ON_ERROR_STOP=1 "$@"; }

# Контрольные цифры базы (см. deploy/sql/manifest.sql).
manifest() { psql_db < "$BACKUP_HERE/../sql/manifest.sql"; }

ping_health() { # $1 = "" или "/fail"
  [ -n "${HEALTHCHECK_URL:-}" ] || return 0
  curl -fsS -m 10 --retry 3 "${HEALTHCHECK_URL}${1:-}" >/dev/null 2>&1 || true
}
