#!/usr/bin/env bash
# Генерация секретов для нового стека Supabase и приложения. Значения пишутся
# ТОЛЬКО в файл (chmod 600), на экран не выводятся. Существующий файл не
# перезаписывается. Требуется openssl.
#
# Использование: deploy/scripts/gen-secrets.sh [файл-результат]
#   по умолчанию deploy/env/generated-secrets.env (в git не попадает)
#
# Ключи ANON_KEY и SERVICE_ROLE_KEY — JWT HS256, подписанные JWT_SECRET,
# срок действия 10 лет (как в самостоятельной установке Supabase).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${1:-$HERE/../env/generated-secrets.env}"
[ -e "$OUT" ] && { echo "Файл $OUT уже есть: не перезаписываю." >&2; exit 2; }
command -v openssl >/dev/null || { echo "Нужен openssl" >&2; exit 2; }

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

make_jwt() { # $1 роль, $2 секрет
  local header payload iat exp unsigned sig
  iat="$(date +%s)"
  exp="$((iat + 10 * 365 * 24 * 3600))"
  header="$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)"
  payload="$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$iat" "$exp" | b64url)"
  unsigned="$header.$payload"
  sig="$(printf '%s' "$unsigned" | openssl dgst -sha256 -hmac "$2" -binary | b64url)"
  printf '%s.%s' "$unsigned" "$sig"
}

JWT_SECRET="$(openssl rand -hex 32)"

umask 077
{
  echo "# Сгенерировано $(date -u +%Y-%m-%dT%H:%M:%SZ). Хранить как секрет, в git не добавлять."
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
  echo "JWT_SECRET=$JWT_SECRET"
  echo "ANON_KEY=$(make_jwt anon "$JWT_SECRET")"
  echo "SERVICE_ROLE_KEY=$(make_jwt service_role "$JWT_SECRET")"
  echo "SECRET_KEY_BASE=$(openssl rand -hex 64)"
  echo "VAULT_ENC_KEY=$(openssl rand -hex 16)"
  echo "PG_META_CRYPTO_KEY=$(openssl rand -hex 16)"
  echo "DASHBOARD_PASSWORD=$(openssl rand -hex 16)"
  echo "CRON_SECRET=$(openssl rand -hex 32)"
} > "$OUT"
chmod 600 "$OUT"

echo "Секреты записаны в $OUT (права 600). Значения на экран не выводились."
echo "Перенесите их в .env Supabase и deploy/env/app.env (ANON_KEY -> NEXT_PUBLIC_SUPABASE_ANON_KEY,"
echo "SERVICE_ROLE_KEY -> SUPABASE_SERVICE_ROLE_KEY), затем удалите файл или спрячьте в менеджер паролей."
