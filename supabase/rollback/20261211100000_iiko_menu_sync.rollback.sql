-- ОТКАТ интеграции меню iiko (обратное действие к миграции
-- 20261211100000_iiko_menu_sync.sql).
--
-- Это НЕ миграция и не применяется автоматически: лежит отдельно от
-- supabase/migrations и запускается вручную только при необходимости
-- (Supabase → SQL Editor, целиком, одним запуском).
--
-- Что делает (в одной транзакции: либо всё, либо ничего):
--   1. снимает триггеры защиты и удаляет функции синхронизации;
--   2. удаляет блюда, импортированные из iiko (source = 'iiko');
--   3. удаляет таблицы категорий, связей и журнала синхронизации;
--   4. удаляет добавленные колонки из menu_items.
--
-- Чего НЕ трогает: прежние ручные блюда (source = 'manual'), заказы, брони,
-- профили, пользователей, любые другие таблицы. Строки order_items с
-- импортированными блюдами остаются: связь menu_item_id по схеме
-- «on delete set null» обнуляется, а название, цена и количество в строке
-- заказа сохраняются (история заказа не ломается). Избранное клиентов
-- (favorites) для импортированных блюд удаляется каскадом: после первого
-- импорта оно может появиться только если клиент успел добавить блюдо.
--
-- Идемпотентен: повторный запуск ничего не ломает.
--
-- ПОРЯДОК ПРИ ОТКАТЕ БОЕВОГО САЙТА: сначала этот скрипт, затем возврат
-- прежнего деплоя на Vercel (docs/iiko-production-deploy.md). Между шагами
-- новый код продолжает показывать доставку через запасной запрос к
-- menu_items, поэтому клиенты не теряют меню.

begin;

-- Сколько блюд iiko будет удалено (только для журнала, в Messages).
do $$
declare
  n int := 0;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'menu_items' and column_name = 'source'
  ) then
    execute 'select count(*) from public.menu_items where source = ''iiko''' into n;
  end if;
  raise notice 'Блюд iiko к удалению: %', n;
end $$;

-- 1. Триггеры и функции
drop trigger if exists menu_items_iiko_rules_trg on public.menu_items;
drop trigger if exists menu_items_iiko_no_delete_trg on public.menu_items;

drop function if exists public.menu_items_iiko_rules();
drop function if exists public.menu_items_iiko_no_delete();
drop function if exists public.apply_iiko_menu(uuid, jsonb, jsonb, boolean);
drop function if exists public.apply_iiko_stoplist(uuid, jsonb);
drop function if exists public.iiko_apply_stoplist_internal(jsonb);
drop function if exists public.start_menu_sync(text, text, uuid);
drop function if exists public.finish_menu_sync(uuid, text, text, jsonb);
drop function if exists public.get_public_menu();

-- 2. Импортированные блюда (колонка source может уже отсутствовать при
--    повторном запуске).
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'menu_items' and column_name = 'source'
  ) then
    execute 'delete from public.menu_items where source = ''iiko''';
  end if;
end $$;

-- 3. Таблицы (индексы, политики RLS и внешние ключи уходят вместе с ними)
drop table if exists public.menu_item_categories;
drop table if exists public.menu_categories;
drop table if exists public.menu_sync_runs;

-- 4. Колонки menu_items (индексы и ограничение menu_items_source_check
--    удаляются вместе с колонками)
alter table public.menu_items
  drop column if exists source,
  drop column if exists iiko_key,
  drop column if exists iiko_product_id,
  drop column if exists iiko_size_id,
  drop column if exists iiko_menu_item_id,
  drop column if exists iiko_sku,
  drop column if exists iiko_weight,
  drop column if exists iiko_measure_unit,
  drop column if exists iiko_modifiers,
  drop column if exists iiko_in_menu,
  drop column if exists iiko_stopped,
  drop column if exists iiko_stock_balance,
  drop column if exists site_hidden,
  drop column if exists iiko_synced_at,
  drop column if exists iiko_stoplist_synced_at;

commit;
