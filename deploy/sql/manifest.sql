-- Контрольные цифры базы: строки «имя|значение». Только чтение.
-- Используется резервным копированием (до и после дампа) и проверкой
-- восстановления. Таблицы, которых ещё нет в базе, пропускаются.
--
-- Запуск (нужен именно psql: используется \gexec):
--   psql -At -F'|' -f deploy/sql/manifest.sql
--
-- Сначала запросы-счётчики по списку таблиц собираются и выполняются через
-- \gexec (без XML-функций, которых может не быть в сборке Postgres).
select format('select %L, count(*) from %s', t, t)
from unnest(array[
  'auth.users', 'auth.identities',
  'public.profiles', 'public.orders', 'public.order_items', 'public.order_revisions',
  'public.reservations', 'public.menu_items', 'public.menu_categories',
  'public.menu_item_categories', 'public.menu_sync_runs', 'public.promotions',
  'public.favorites', 'public.delivery_settings',
  'storage.buckets', 'storage.objects'
]) as t
where to_regclass(t) is not null
\gexec

select 'policies', count(*) from pg_policies where schemaname in ('public', 'storage');

select 'functions_public', count(*)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public';

select 'triggers', count(*)
  from pg_trigger tg
  join pg_class c on c.oid = tg.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where not tg.tgisinternal
   and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users'));

select format('select %L, coalesce(max(order_number), 0) from public.orders', 'max_order_number')
where to_regclass('public.orders') is not null
\gexec
