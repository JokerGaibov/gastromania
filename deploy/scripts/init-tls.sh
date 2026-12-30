#!/usr/bin/env bash
# Первый выпуск сертификатов Let's Encrypt (HTTP-01, режим standalone).
# Запускается ОДИН РАЗ до первого старта nginx: порт 80 должен быть свободен,
# а DNS-записи доменов (APP_DOMAIN, API_DOMAIN) указывать на этот сервер
# (Cloudflare в режиме «только DNS»). Дальнейшее продление делает контейнер
# certbot из docker-compose.yml. ЧЕРНОВИК, не запускался.
#
# Использование: deploy/scripts/init-tls.sh [путь/к/app.env]
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${1:-$HERE/../env/app.env}"
[ -f "$ENV_FILE" ] || { echo "Нет файла $ENV_FILE" >&2; exit 2; }
set -a; . "$ENV_FILE"; set +a

: "${APP_DOMAIN:?APP_DOMAIN не задан}"
: "${LETSENCRYPT_EMAIL:?LETSENCRYPT_EMAIL не задан}"
CERTBOT_IMAGE="${CERTBOT_IMAGE:-certbot/certbot:v3.3.0}"
# Том из docker-compose.yml: имя = <проект>_letsencrypt.
VOLUME="${LETSENCRYPT_VOLUME:-gastromania_letsencrypt}"
STAGING_FLAG=()
# Для репетиции (лимиты Let's Encrypt!): STAGING=1 deploy/scripts/init-tls.sh
[ "${STAGING:-0}" = "1" ] && STAGING_FLAG=(--staging)

docker volume create "$VOLUME" >/dev/null

domains=("$APP_DOMAIN")
[ -n "${API_DOMAIN:-}" ] && domains+=("$API_DOMAIN")

for d in "${domains[@]}"; do
  echo "Выпускаю сертификат для $d"
  docker run --rm -p 80:80 -v "$VOLUME:/etc/letsencrypt" "$CERTBOT_IMAGE" \
    certonly --standalone --non-interactive --agree-tos \
    -m "$LETSENCRYPT_EMAIL" -d "$d" "${STAGING_FLAG[@]}"
done
echo "Готово. Теперь можно запускать: docker compose --env-file ... up -d"
