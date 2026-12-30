-- Интеграция внешнего меню iiko (iikoCloud) → Supabase → сайт.
--
-- Архитектура: iikoCloud → серверная синхронизация (route handler на
-- Vercel, service_role) → эта схема → сайт. iiko — единственный источник
-- данных меню; Supabase хранит последнюю успешно синхронизированную копию,
-- поэтому при недоступности iiko сайт продолжает показывать прежнее меню.
--
-- Что делает миграция:
--  1. Расширяет menu_items полями iiko. Существующие строки не трогаются:
--     source по умолчанию 'manual', связи order_items / favorites живы.
--  2. Заводит menu_categories + menu_item_categories — реальные группы
--     внешнего меню iiko. Это НЕ menu_items.category: та колонка остаётся
--     маркетинговой/устаревшей (signature, business_lunch, banquet,
--     delivery) и синхронизацией не затрагивается.
--  3. Журнал запусков menu_sync_runs + блокировка от параллельных запусков.
--  4. Функции apply_iiko_menu / apply_iiko_stoplist: вся запись — одной
--     транзакцией (либо всё, либо ничего), с защитой от пустого или
--     подозрительно урезанного ответа iiko.
--  5. Триггер: is_active для блюд iiko ВЫЧИСЛЯЕТСЯ (есть в меню И не в
--     стоп-листе И не скрыто на сайте). Благодаря этому create_order(),
--     /delivery и админка, которые уже читают is_active, автоматически
--     учитывают стоп-лист iiko, а вручную «включить» блюдо из стоп-листа
--     невозможно. create_order() и admin_update_order_items() не менялись.
--  6. get_public_menu() — публичное чтение для /menu (RLS скрывает
--     неактивные строки, а на /menu недоступные блюда показываются с
--     пометкой).
--
-- Что НЕ делает: не удаляет блюда, не меняет заказы (order_items хранит
-- исторические название/цену), не трогает create_order(), не отправляет
-- ничего в iiko. Идемпотентна.

-- ---------------------------------------------------------------------------
-- 1. menu_items
-- ---------------------------------------------------------------------------

alter table public.menu_items
  add column if not exists source text not null default 'manual',
  -- Стабильный ключ строки: productId, а для многоразмерных блюд
  -- productId:sizeId. Один продукт = одна карточка, даже если он лежит в
  -- нескольких группах меню (группы — в menu_item_categories).
  add column if not exists iiko_key text,
  add column if not exists iiko_product_id text,
  add column if not exists iiko_size_id text,
  add column if not exists iiko_menu_item_id text,
  add column if not exists iiko_sku text,
  -- Сырые значения из iiko. Единицу измерения iiko отдаёт у продукта
  -- («порц», «шт»), а не у веса, поэтому «граммы» из них автоматически не
  -- выводятся — решение о показе принимает интерфейс (lib/menu/format.ts).
  add column if not exists iiko_weight numeric(10,3),
  add column if not exists iiko_measure_unit text,
  add column if not exists iiko_modifiers jsonb,
  -- false = позиция исключена из внешнего меню или скрыта в iiko. Строка
  -- физически остаётся (заказы, избранное).
  add column if not exists iiko_in_menu boolean not null default true,
  add column if not exists iiko_stopped boolean not null default false,
  add column if not exists iiko_stock_balance numeric(12,3),
  -- Локальная настройка сайта (не данные меню): скрыть блюдо на сайте,
  -- не трогая iiko. Синхронизация это поле не перезаписывает.
  add column if not exists site_hidden boolean not null default false,
  add column if not exists iiko_synced_at timestamptz,
  add column if not exists iiko_stoplist_synced_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'menu_items_source_check'
  ) then
    alter table public.menu_items
      add constraint menu_items_source_check check (source in ('manual', 'iiko'));
  end if;
end $$;

-- Обычный (не частичный) уникальный индекс: нужен для on conflict (iiko_key).
-- NULL в уникальном индексе не конфликтуют, поэтому ручные блюда не мешают.
create unique index if not exists menu_items_iiko_key_uidx
  on public.menu_items (iiko_key);

create index if not exists menu_items_source_idx
  on public.menu_items (source, iiko_in_menu);

-- ---------------------------------------------------------------------------
-- 2. Категории меню iiko
-- ---------------------------------------------------------------------------

create table if not exists public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  iiko_group_id text not null unique,
  name text not null,
  -- Порядок групп = порядок в ответе iiko (отдельного поля порядка у групп
  -- внешнего меню нет).
  sort_order int not null default 0,
  is_in_menu boolean not null default true,
  synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_item_categories (
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  category_id uuid not null references public.menu_categories(id) on delete cascade,
  -- Порядок блюда внутри именно этой группы.
  sort_order int not null default 0,
  primary key (menu_item_id, category_id)
);

create index if not exists menu_item_categories_category_idx
  on public.menu_item_categories (category_id, sort_order);

alter table public.menu_categories enable row level security;
alter table public.menu_item_categories enable row level security;

-- Публика читает меню через get_public_menu(), напрямую эти таблицы ей не
-- нужны. Админ читает для панели. Записи нет ни у кого, кроме service_role
-- (он обходит RLS) — то есть только серверная синхронизация.
drop policy if exists "menu_categories_admin_read" on public.menu_categories;
create policy "menu_categories_admin_read" on public.menu_categories
  for select using (public.is_admin());

drop policy if exists "menu_item_categories_admin_read" on public.menu_item_categories;
create policy "menu_item_categories_admin_read" on public.menu_item_categories
  for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 3. Журнал синхронизации и блокировка
-- ---------------------------------------------------------------------------

create table if not exists public.menu_sync_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('full', 'stoplist')),
  trigger text not null default 'manual' check (trigger in ('manual', 'cron', 'script')),
  status text not null default 'running' check (status in ('running', 'success', 'failed')),
  started_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  items_total int,
  added int,
  updated int,
  hidden int,
  restored int,
  stopped int,
  categories int,
  error text,
  details jsonb
);

-- Не более одного активного запуска одновременно: второй insert со
-- status = 'running' упрётся в этот индекс (см. start_menu_sync).
create unique index if not exists menu_sync_runs_single_running_uidx
  on public.menu_sync_runs ((true)) where status = 'running';

create index if not exists menu_sync_runs_started_idx
  on public.menu_sync_runs (started_at desc);

alter table public.menu_sync_runs enable row level security;

drop policy if exists "menu_sync_runs_admin_read" on public.menu_sync_runs;
create policy "menu_sync_runs_admin_read" on public.menu_sync_runs
  for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 4. Защита данных iiko от ручной правки + вычисление is_active
-- ---------------------------------------------------------------------------

create or replace function public.menu_items_iiko_rules()
returns trigger
language plpgsql
as $$
declare
  v_role text := auth.role();
begin
  -- Ограничения действуют только для запросов от имени пользователя сайта.
  -- service_role (серверная синхронизация) и SQL Editor (role не задана)
  -- проходят.
  if v_role in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.source = 'iiko' then
      raise exception 'Блюда iiko создаются только синхронизацией';
    end if;

    if tg_op = 'UPDATE' and old.source = 'iiko' then
      -- Админу остаются только локальные настройки сайта:
      -- available_for_delivery и site_hidden. Всё остальное — данные iiko.
      if (new.name, new.description, new.price, new.category, new.image_url,
          new.sort_order, new.source, new.iiko_key, new.iiko_product_id,
          new.iiko_size_id, new.iiko_menu_item_id, new.iiko_sku, new.iiko_weight,
          new.iiko_measure_unit, new.iiko_modifiers, new.iiko_in_menu,
          new.iiko_stopped, new.iiko_stock_balance, new.is_active)
         is distinct from
         (old.name, old.description, old.price, old.category, old.image_url,
          old.sort_order, old.source, old.iiko_key, old.iiko_product_id,
          old.iiko_size_id, old.iiko_menu_item_id, old.iiko_sku, old.iiko_weight,
          old.iiko_measure_unit, old.iiko_modifiers, old.iiko_in_menu,
          old.iiko_stopped, old.iiko_stock_balance, old.is_active)
      then
        raise exception 'Блюдо синхронизируется из iiko и не редактируется на сайте. Измените его в iikoWeb';
      end if;
    end if;

    if tg_op = 'UPDATE' and old.source = 'manual' and new.source = 'iiko' then
      raise exception 'Нельзя превратить ручное блюдо в блюдо iiko';
    end if;
  end if;

  -- Итоговая доступность блюда iiko: стоп-лист и исключение из меню iiko
  -- сильнее любых локальных настроек.
  if new.source = 'iiko' then
    new.is_active := new.iiko_in_menu and not new.iiko_stopped and not new.site_hidden;
  end if;

  return new;
end;
$$;

drop trigger if exists menu_items_iiko_rules_trg on public.menu_items;
create trigger menu_items_iiko_rules_trg
  before insert or update on public.menu_items
  for each row execute function public.menu_items_iiko_rules();

create or replace function public.menu_items_iiko_no_delete()
returns trigger
language plpgsql
as $$
begin
  if old.source = 'iiko' and auth.role() in ('authenticated', 'anon') then
    raise exception 'Блюдо iiko нельзя удалить на сайте: оно исчезнет из меню, когда его уберут из внешнего меню iiko';
  end if;
  return old;
end;
$$;

drop trigger if exists menu_items_iiko_no_delete_trg on public.menu_items;
create trigger menu_items_iiko_no_delete_trg
  before delete on public.menu_items
  for each row execute function public.menu_items_iiko_no_delete();

-- ---------------------------------------------------------------------------
-- 5. Функции синхронизации (вызываются только серверным service_role)
-- ---------------------------------------------------------------------------

-- Захват блокировки. Возвращает id запуска или null, если другой запуск ещё
-- идёт. Запуск, висящий дольше 10 минут, считается зависшим и закрывается.
create or replace function public.start_menu_sync(
  p_kind text,
  p_trigger text default 'manual',
  p_started_by uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  update public.menu_sync_runs
  set status = 'failed',
      finished_at = now(),
      error = 'Запуск не завершился за 10 минут и был прерван'
  where status = 'running' and started_at < now() - interval '10 minutes';

  insert into public.menu_sync_runs (kind, trigger, status, started_by)
  values (p_kind, p_trigger, 'running', p_started_by)
  returning id into v_id;

  return v_id;
exception
  when unique_violation then
    return null;
end;
$$;

create or replace function public.finish_menu_sync(
  p_run_id uuid,
  p_status text,
  p_error text default null,
  p_details jsonb default null
) returns void
language sql
security definer
set search_path = public
as $$
  update public.menu_sync_runs
  set status = p_status,
      finished_at = now(),
      error = p_error,
      details = coalesce(p_details, details)
  where id = p_run_id and status = 'running';
$$;

-- Внутренняя: применяет стоп-лист. Никому не выдаётся.
-- p_stopped: [{"product_id": "...", "size_id": null|"...", "balance": 0}, ...]
-- Блюдо в стопе, если для него есть запись с остатком <= 0. Остаток > 0
-- (ограниченное количество) блюдо не блокирует, только запоминается.
create or replace function public.iiko_apply_stoplist_internal(p_stopped jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stopped int;
  v_changed int := 0;
  v_rows int;
begin
  -- Блюдо считается стоп-листным, если есть запись с остатком <= 0 на его
  -- продукт (без размера — на все размеры, с размером — на этот размер; если
  -- у самого блюда размера нет — запись на продукт относится к нему).
  with s as (
    select x->>'product_id' as product_id,
           nullif(x->>'size_id', '') as size_id,
           (x->>'balance')::numeric as balance
    from jsonb_array_elements(coalesce(p_stopped, '[]'::jsonb)) x
  ),
  stop as (
    select product_id, size_id, min(balance) as balance
    from s where balance <= 0
    group by product_id, size_id
  )
  update public.menu_items m
  set iiko_stopped = true,
      iiko_stock_balance = stop.balance,
      iiko_stoplist_synced_at = now()
  from stop
  where m.source = 'iiko'
    and m.iiko_product_id = stop.product_id
    and (stop.size_id is null or m.iiko_size_id is null or m.iiko_size_id = stop.size_id)
    and (m.iiko_stopped = false or m.iiko_stock_balance is distinct from stop.balance);
  get diagnostics v_rows = row_count;
  v_changed := v_changed + v_rows;

  -- Всё, чего в стоп-листе больше нет (или остаток стал положительным),
  -- снимается со стопа. Положительный остаток запоминается.
  with s as (
    select x->>'product_id' as product_id,
           nullif(x->>'size_id', '') as size_id,
           (x->>'balance')::numeric as balance
    from jsonb_array_elements(coalesce(p_stopped, '[]'::jsonb)) x
  )
  update public.menu_items m
  set iiko_stopped = false,
      iiko_stock_balance = (
        select min(s.balance) from s
        where s.product_id = m.iiko_product_id
          and (s.size_id is null or m.iiko_size_id is null or s.size_id = m.iiko_size_id)
      ),
      iiko_stoplist_synced_at = now()
  where m.source = 'iiko'
    and m.iiko_stopped = true
    and not exists (
      select 1 from s
      where s.balance <= 0
        and s.product_id = m.iiko_product_id
        and (s.size_id is null or m.iiko_size_id is null or s.size_id = m.iiko_size_id)
    );
  get diagnostics v_rows = row_count;
  v_changed := v_changed + v_rows;

  select count(*) into v_stopped
  from public.menu_items where source = 'iiko' and iiko_stopped;

  return jsonb_build_object('stopped', v_stopped, 'changed', v_changed);
end;
$$;

-- Только стоп-лист (частый лёгкий запуск).
create or replace function public.apply_iiko_stoplist(p_run_id uuid, p_stopped jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res jsonb;
begin
  if p_stopped is null or jsonb_typeof(p_stopped) <> 'array' then
    raise exception 'Некорректный стоп-лист: ожидался массив';
  end if;

  v_res := public.iiko_apply_stoplist_internal(p_stopped);

  update public.menu_sync_runs
  set status = 'success', finished_at = now(),
      stopped = (v_res->>'stopped')::int,
      updated = (v_res->>'changed')::int
  where id = p_run_id and status = 'running';

  return v_res;
end;
$$;

-- Полная синхронизация меню (+ стоп-лист в той же транзакции).
-- p_payload:
--   { "categories": [{"iiko_group_id","name","sort_order"}],
--     "items": [{"iiko_key","product_id","size_id","menu_item_id","sku","name",
--                "description","price","image_url","weight","measure_unit",
--                "sort_order","modifiers","in_menu",
--                "groups":[{"iiko_group_id","sort_order"}]}] }
-- p_stopped: как в apply_iiko_stoplist или null (стоп-лист не трогать).
-- p_force: отключает защиту от резкого сокращения меню (ручная кнопка
-- владельца, когда меню действительно урезали).
-- Не перезаписывает: category, available_for_delivery, site_hidden —
-- локальные настройки сайта.
create or replace function public.apply_iiko_menu(
  p_run_id uuid,
  p_payload jsonb,
  p_stopped jsonb default null,
  p_force boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb := coalesce(p_payload->'items', '[]'::jsonb);
  v_cats jsonb := coalesce(p_payload->'categories', '[]'::jsonb);
  v_total int;
  v_visible int;
  v_prev int;
  v_added int := 0;
  v_updated int := 0;
  v_hidden int := 0;
  v_restored int := 0;
  v_hidden_total int;
  v_stop jsonb := jsonb_build_object('stopped', null);
begin
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'iiko вернул пустое меню: синхронизация отменена, сайт сохранил прежние данные';
  end if;

  v_total := jsonb_array_length(v_items);
  select count(*) into v_visible
  from jsonb_array_elements(v_items) x where (x->>'in_menu')::boolean;

  if v_visible = 0 then
    raise exception 'В ответе iiko нет ни одной видимой позиции: синхронизация отменена';
  end if;

  select count(*) into v_prev
  from public.menu_items where source = 'iiko' and iiko_in_menu;

  -- Защита от битого ответа: меню не может внезапно сократиться вдвое.
  if not p_force and v_prev >= 20 and v_visible < v_prev * 0.5 then
    raise exception 'Подозрительное сокращение меню: было %, пришло %. Синхронизация отменена (при настоящем сокращении запустите вручную с подтверждением)',
      v_prev, v_visible;
  end if;

  -- Категории.
  insert into public.menu_categories (iiko_group_id, name, sort_order, is_in_menu, synced_at)
  select x->>'iiko_group_id', x->>'name', (x->>'sort_order')::int, true, now()
  from jsonb_array_elements(v_cats) x
  on conflict (iiko_group_id) do update
    set name = excluded.name,
        sort_order = excluded.sort_order,
        is_in_menu = true,
        synced_at = now();

  update public.menu_categories
  set is_in_menu = false
  where is_in_menu
    and iiko_group_id <> all (select x->>'iiko_group_id' from jsonb_array_elements(v_cats) x);

  -- Сколько ранее скрытых блюд вернулось в меню (для отчёта).
  select count(*) into v_restored
  from public.menu_items m
  join jsonb_array_elements(v_items) x on x->>'iiko_key' = m.iiko_key
  where m.source = 'iiko' and not m.iiko_in_menu and (x->>'in_menu')::boolean;

  -- Блюда. category при вставке — служебное значение 'iiko' (колонка NOT
  -- NULL, а настоящие категории живут в menu_categories); при обновлении
  -- category, available_for_delivery и site_hidden не затрагиваются.
  with src as (
    select
      x->>'iiko_key' as iiko_key,
      x->>'product_id' as product_id,
      nullif(x->>'size_id', '') as size_id,
      nullif(x->>'menu_item_id', '') as menu_item_id,
      nullif(x->>'sku', '') as sku,
      x->>'name' as name,
      nullif(x->>'description', '') as description,
      (x->>'price')::numeric as price,
      nullif(x->>'image_url', '') as image_url,
      nullif(x->>'weight', '')::numeric as weight,
      nullif(x->>'measure_unit', '') as measure_unit,
      (x->>'sort_order')::int as sort_order,
      case when jsonb_typeof(x->'modifiers') = 'array' and jsonb_array_length(x->'modifiers') > 0
           then x->'modifiers' else null end as modifiers,
      (x->>'in_menu')::boolean as in_menu
    from jsonb_array_elements(v_items) x
  ),
  up as (
    insert into public.menu_items (
      name, description, price, category, image_url, sort_order, source,
      iiko_key, iiko_product_id, iiko_size_id, iiko_menu_item_id, iiko_sku,
      iiko_weight, iiko_measure_unit, iiko_modifiers, iiko_in_menu, iiko_synced_at
    )
    select
      name, description, price, 'iiko', image_url, sort_order, 'iiko',
      iiko_key, product_id, size_id, menu_item_id, sku,
      weight, measure_unit, modifiers, in_menu, now()
    from src
    on conflict (iiko_key) do update
      set name = excluded.name,
          description = excluded.description,
          price = excluded.price,
          image_url = excluded.image_url,
          sort_order = excluded.sort_order,
          iiko_product_id = excluded.iiko_product_id,
          iiko_size_id = excluded.iiko_size_id,
          iiko_menu_item_id = excluded.iiko_menu_item_id,
          iiko_sku = excluded.iiko_sku,
          iiko_weight = excluded.iiko_weight,
          iiko_measure_unit = excluded.iiko_measure_unit,
          iiko_modifiers = excluded.iiko_modifiers,
          iiko_in_menu = excluded.iiko_in_menu,
          iiko_synced_at = now()
      where (public.menu_items.name, public.menu_items.description, public.menu_items.price,
             public.menu_items.image_url, public.menu_items.sort_order,
             public.menu_items.iiko_product_id, public.menu_items.iiko_size_id,
             public.menu_items.iiko_menu_item_id, public.menu_items.iiko_sku,
             public.menu_items.iiko_weight, public.menu_items.iiko_measure_unit,
             public.menu_items.iiko_modifiers, public.menu_items.iiko_in_menu)
            is distinct from
            (excluded.name, excluded.description, excluded.price,
             excluded.image_url, excluded.sort_order,
             excluded.iiko_product_id, excluded.iiko_size_id,
             excluded.iiko_menu_item_id, excluded.iiko_sku,
             excluded.iiko_weight, excluded.iiko_measure_unit,
             excluded.iiko_modifiers, excluded.iiko_in_menu)
    returning (xmax = 0) as inserted
  )
  select
    count(*) filter (where inserted),
    count(*) filter (where not inserted)
  into v_added, v_updated
  from up;

  -- Позиции, которых больше нет во внешнем меню, скрываем (не удаляем).
  update public.menu_items
  set iiko_in_menu = false, iiko_synced_at = now()
  where source = 'iiko'
    and iiko_in_menu
    and iiko_key <> all (select x->>'iiko_key' from jsonb_array_elements(v_items) x);
  get diagnostics v_hidden = row_count;

  select count(*) into v_hidden_total
  from public.menu_items where source = 'iiko' and not iiko_in_menu;

  -- Принадлежность блюд к группам пересобирается целиком: одно блюдо может
  -- лежать в нескольких группах (карточка при этом одна).
  delete from public.menu_item_categories
  where menu_item_id in (select id from public.menu_items where source = 'iiko');

  insert into public.menu_item_categories (menu_item_id, category_id, sort_order)
  select m.id, c.id, (g->>'sort_order')::int
  from jsonb_array_elements(v_items) x
  cross join lateral jsonb_array_elements(coalesce(x->'groups', '[]'::jsonb)) g
  join public.menu_items m on m.iiko_key = x->>'iiko_key'
  join public.menu_categories c on c.iiko_group_id = g->>'iiko_group_id'
  on conflict do nothing;

  if p_stopped is not null then
    if jsonb_typeof(p_stopped) <> 'array' then
      raise exception 'Некорректный стоп-лист: ожидался массив';
    end if;
    v_stop := public.iiko_apply_stoplist_internal(p_stopped);
  end if;

  update public.menu_sync_runs
  set status = 'success',
      finished_at = now(),
      items_total = v_total,
      added = v_added,
      updated = v_updated,
      hidden = v_hidden_total,
      restored = v_restored,
      stopped = nullif(v_stop->>'stopped', '')::int,
      categories = jsonb_array_length(v_cats)
  where id = p_run_id and status = 'running';

  return jsonb_build_object(
    'items_total', v_total,
    'added', v_added,
    'updated', v_updated,
    'newly_hidden', v_hidden,
    'hidden_total', v_hidden_total,
    'restored', v_restored,
    'stopped', v_stop->'stopped',
    'categories', jsonb_array_length(v_cats)
  );
end;
$$;

revoke all on function public.start_menu_sync(text, text, uuid) from public, anon, authenticated;
revoke all on function public.finish_menu_sync(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.iiko_apply_stoplist_internal(jsonb) from public, anon, authenticated;
revoke all on function public.apply_iiko_stoplist(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.apply_iiko_menu(uuid, jsonb, jsonb, boolean) from public, anon, authenticated;

grant execute on function public.start_menu_sync(text, text, uuid) to service_role;
grant execute on function public.finish_menu_sync(uuid, text, text, jsonb) to service_role;
grant execute on function public.apply_iiko_stoplist(uuid, jsonb) to service_role;
grant execute on function public.apply_iiko_menu(uuid, jsonb, jsonb, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Публичное чтение меню для /menu
-- ---------------------------------------------------------------------------

-- Отдаёт только блюда, которые есть во внешнем меню iiko и не скрыты на
-- сайте. Блюда из стоп-листа ВКЛЮЧЕНЫ с пометкой available = false, чтобы
-- гость видел «временно нет», а не пустоту. Внутренние поля (ключи iiko,
-- остатки, служебные флаги) наружу не отдаются.
create or replace function public.get_public_menu()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'synced_at', (
      select max(finished_at) from public.menu_sync_runs
      where kind = 'full' and status = 'success'
    ),
    'categories', coalesce((
      select jsonb_agg(t.obj order by t.sort_order, t.name)
      from (
        select
          c.sort_order,
          c.name,
          jsonb_build_object(
            'id', c.id,
            'name', c.name,
            'items', (
              select jsonb_agg(
                jsonb_build_object(
                  'id', m.id,
                  'name', m.name,
                  'description', m.description,
                  'price', m.price,
                  'image_url', m.image_url,
                  'weight', m.iiko_weight,
                  'measure_unit', m.iiko_measure_unit,
                  'available', m.is_active,
                  'available_for_delivery', m.available_for_delivery
                )
                order by l.sort_order, m.name
              )
              from public.menu_item_categories l
              join public.menu_items m on m.id = l.menu_item_id
              where l.category_id = c.id
                and m.source = 'iiko'
                and m.iiko_in_menu
                and not m.site_hidden
            )
          ) as obj
        from public.menu_categories c
        where c.is_in_menu
      ) t
      where t.obj->'items' is not null and jsonb_typeof(t.obj->'items') = 'array'
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.get_public_menu() to anon, authenticated;
