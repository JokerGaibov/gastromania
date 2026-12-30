#!/usr/bin/env bash
# Подставляет значения окружения в SQL-шаблон: каждое __ИМЯ__ заменяется на
# значение переменной ИМЯ. Результат пишется в файл (chmod 600), потому что
# может содержать ключи. Если переменная не задана — ошибка.
#
# Использование:
#   TELEGRAM_NOTIFY_URL=... TELEGRAM_NOTIFY_JWT=... \
#     deploy/scripts/render-sql.sh deploy/sql/telegram-webhook.sql.template /tmp/telegram.sql
#   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < /tmp/telegram.sql
set -euo pipefail

[ "$#" -eq 2 ] || { echo "Использование: $0 шаблон результат" >&2; exit 2; }
template="$1"; out="$2"
[ -f "$template" ] || { echo "Нет шаблона $template" >&2; exit 2; }

tmp="$(mktemp)"
trap 'rm -f "$tmp" "$tmp.next"' EXIT
cp "$template" "$tmp"

# Подстановка через awk (index/substr, без регулярных выражений): одинаково
# работает в любой версии bash и не трактует символы & \ / в значениях.
count=0
while IFS= read -r placeholder; do
  [ -n "$placeholder" ] || continue
  name="${placeholder#__}"; name="${name%__}"
  value="${!name:-}"
  [ -n "$value" ] || { echo "Не задана переменная $name" >&2; exit 2; }
  PLACEHOLDER="$placeholder" VALUE="$value" awk '
    BEGIN { p = ENVIRON["PLACEHOLDER"]; v = ENVIRON["VALUE"] }
    { line = $0; res = ""
      while ((i = index(line, p)) > 0) { res = res substr(line, 1, i - 1) v; line = substr(line, i + length(p)) }
      print res line }' "$tmp" > "$tmp.next"
  mv "$tmp.next" "$tmp"
  count=$((count + 1))
done < <(grep -oE '__[A-Z][A-Z0-9_]*__' "$template" | sort -u)

umask 077
cat "$tmp" > "$out"
chmod 600 "$out"
echo "Записано: $out (права 600). Подставлено переменных: $count."
