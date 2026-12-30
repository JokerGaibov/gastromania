-- Онлайн-оплата (интернет-эквайринг Сбербанка): схема, защитные триггеры и
-- атомарные функции. ПОДГОТОВЛЕНА, К БОЕВОЙ БАЗЕ НЕ ПРИМЕНЯЛАСЬ.
--
-- Принципы:
--  * Платёжные данные меняет только серверный код через service_role. Клиент
--    (anon/authenticated) не может ни записать, ни прочитать платёжные таблицы;
--    payment_status/paid_at уже защищены триггером из 20260911230000, здесь
--    тем же способом защищены refunded_amount и payment_method_choice.
--  * Сумма платежа берётся из orders.total_amount внутри БД, а не от клиента.
--  * Один активный платёж на заказ (частичный уникальный индекс) — защита от
--    двойного нажатия «Оплатить» и от гонок двух вкладок.
--  * Любая запись о платеже — через функции ниже; каждая блокирует строку
--    заказа (for update), поэтому повторные и параллельные уведомления банка
--    безопасны: итог один, дублей оплаты и Telegram-сообщений нет.
--  * Карточные данные (PAN, CVV) не хранятся и не передаются через сайт:
--    ввод только на защищённой странице банка. В provider_payload попадает
--    только очищенный ответ шлюза (без номера карты).
--
-- Деньги: суммы платежей в минимальных единицах (копейки, integer) — так их
-- принимает и возвращает шлюз; в orders суммы по-прежнему numeric(10,2) в рублях.

-- === Колонки заказа ===
alter table public.orders
  add column if not exists refunded_amount numeric(10,2) not null default 0,
  add column if not exists payment_method_choice text;

do $$
declare cons record;
begin
  for cons in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%payment_method_choice%'
  loop
    execute format('alter table public.orders drop constraint %I', cons.conname);
  end loop;
end $$;
alter table public.orders add constraint orders_payment_method_choice_check
  check (payment_method_choice is null or payment_method_choice in ('sbp', 'sberpay', 'card'));
alter table public.orders add constraint orders_refunded_amount_check
  check (refunded_amount >= 0);

-- === Попытки оплаты ===
create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null check (provider in ('sberbank', 'mock')),
  -- full — оплата заказа целиком; surcharge — доплата после увеличения заказа
  kind text not null default 'full' check (kind in ('full', 'surcharge')),
  method text not null check (method in ('sbp', 'sberpay', 'card')),
  -- Номер, который мы передаём банку как orderNumber (уникален в нашей системе;
  -- у банка ограничение 36 символов).
  provider_order_number text not null unique,
  -- Идентификатор заказа в шлюзе (mdOrder / orderId), приходит после register.
  provider_order_id text unique,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default '643',
  status text not null default 'created' check (status in (
    'created',        -- запись создана, заказ в шлюзе ещё не зарегистрирован
    'registered',     -- заказ зарегистрирован, клиент идёт на страницу банка
    'paid',           -- оплата подтверждена серверной сверкой со шлюзом
    'paid_duplicate', -- деньги получены по заказу, который уже оплачен (нужен возврат)
    'failed',         -- банк отклонил оплату / ошибка регистрации
    'expired',        -- время на оплату вышло
    'cancelled',      -- отменена (возврат холда / отмена)
    'superseded',     -- заменена новой попыткой (может запоздало оплатиться)
    'needs_review'    -- данные банка не сошлись с заказом: вручную
  )),
  form_url text,
  attempt_no integer not null,
  expires_at timestamptz not null,
  last_checked_at timestamptz,
  error_code text,
  error_message text,
  provider_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, attempt_no)
);

create unique index if not exists payment_attempts_one_active_per_order
  on public.payment_attempts (order_id) where status in ('created', 'registered');
create index if not exists payment_attempts_status_idx on public.payment_attempts (status, created_at);

-- === Журнал платёжных событий (только добавление) ===
create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  attempt_id uuid references public.payment_attempts(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  source text not null check (source in ('callback', 'poll', 'return', 'reconcile', 'admin', 'system')),
  event text not null,
  -- Идемпотентность уведомлений: одинаковый ключ для одного и того же
  -- события не записывается второй раз и не применяется второй раз.
  dedupe_key text,
  details jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists payment_events_dedupe_uidx
  on public.payment_events (attempt_id, dedupe_key) where dedupe_key is not null;
create index if not exists payment_events_order_idx on public.payment_events (order_id, created_at);

-- === Возвраты ===
create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  attempt_id uuid not null references public.payment_attempts(id) on delete restrict,
  amount_minor integer not null check (amount_minor > 0),
  status text not null default 'requested' check (status in ('requested', 'succeeded', 'failed')),
  reason text not null,
  requested_by uuid references public.profiles(id) on delete set null,
  -- Ключ идемпотентности возврата (externalRefundId у банка): повтор запроса
  -- с тем же ключом шлюз обрабатывает как повтор, а не как новый возврат.
  external_refund_id text not null unique,
  error_message text,
  provider_payload jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists payment_refunds_order_idx on public.payment_refunds (order_id, created_at);
-- Не больше одного незавершённого возврата на заказ: параллельные возвраты невозможны даже при гонке.
create unique index if not exists payment_refunds_one_in_flight on public.payment_refunds (order_id) where status = 'requested';

-- === Доступ: только service_role; для персонала — чтение через админку ===
alter table public.payment_attempts enable row level security;
alter table public.payment_events enable row level security;
alter table public.payment_refunds enable row level security;

drop policy if exists "payment_attempts_admin_read" on public.payment_attempts;
create policy "payment_attempts_admin_read" on public.payment_attempts
  for select using (public.is_admin());
drop policy if exists "payment_events_admin_read" on public.payment_events;
create policy "payment_events_admin_read" on public.payment_events
  for select using (public.is_admin());
drop policy if exists "payment_refunds_admin_read" on public.payment_refunds;
create policy "payment_refunds_admin_read" on public.payment_refunds
  for select using (public.is_admin());
-- Политик на insert/update/delete нет намеренно: пишет только service_role (он обходит RLS).

revoke all on public.payment_attempts, public.payment_events, public.payment_refunds from anon, authenticated;
grant select on public.payment_attempts, public.payment_events, public.payment_refunds to authenticated;

-- === Защита платёжных полей заказа от правки с клиента ===
-- payment_status/paid_at защищает orders_guard_payment_status (20260911230000).
-- Добавляем refunded_amount и payment_method_choice: менять их может только
-- service_role (функции ниже вызываются серверным кодом).
create or replace function public.guard_order_payment_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.refunded_amount is distinct from old.refunded_amount
      or new.payment_method_choice is distinct from old.payment_method_choice)
     and auth.role() is distinct from 'service_role' then
    raise exception 'Платёжные поля заказа может менять только серверный платёжный модуль';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_payment_fields on public.orders;
create trigger orders_guard_payment_fields
  before update on public.orders
  for each row execute function public.guard_order_payment_fields();


-- === Финансовые поля заказа: никаких прямых правок с клиента, включая администратора ===
-- Политика orders_admin_manage (20260802000001) даёт администратору UPDATE по
-- любым колонкам, то есть он мог напрямую записать total_amount, paid_amount,
-- pending_balance_amount, refunded_amount. Триггер ниже закрывает это: если
-- запрос идёт от клиентской роли (authenticated/anon — так выполняются запросы
-- из браузера и PostgREST), финансовые колонки менять нельзя ВООБЩЕ. Изменения
-- возможны только изнутри защищённых функций (security definer: admin_update_order_items,
-- payment_*; внутри них current_user — владелец функции) и из серверного
-- кода под service_role. Функция триггера намеренно НЕ security definer:
-- ей нужен current_user вызывающего контекста.
create or replace function public.guard_order_financial_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.total_amount is distinct from old.total_amount
          or new.delivery_fee is distinct from old.delivery_fee
          or new.paid_amount is distinct from old.paid_amount
          or new.pending_balance_amount is distinct from old.pending_balance_amount
          or new.refunded_amount is distinct from old.refunded_amount
          or new.payment_method_choice is distinct from old.payment_method_choice) then
    raise exception 'Финансовые поля заказа меняются только через защищённые функции (изменение состава, платёжный модуль)';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_financial_fields on public.orders;
create trigger orders_guard_financial_fields
  before update on public.orders
  for each row execute function public.guard_order_financial_fields();

-- Журнал финансовых изменений: триггер пишет КАЖДОЕ изменение денежных
-- полей и статуса оплаты независимо от того, какая функция его сделала.
-- Таблица только для добавления: ни обновить, ни удалить запись нельзя.
create table if not exists public.order_money_audit (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  actor uuid,
  db_role text not null,
  operation text not null,
  old_values jsonb not null,
  new_values jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists order_money_audit_order_idx on public.order_money_audit (order_id, created_at);
alter table public.order_money_audit enable row level security;
drop policy if exists "order_money_audit_admin_read" on public.order_money_audit;
create policy "order_money_audit_admin_read" on public.order_money_audit for select using (public.is_admin());
revoke all on public.order_money_audit from anon, authenticated;
grant select on public.order_money_audit to authenticated;

create or replace function public.audit_order_financial_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.order_money_audit (order_id, actor, db_role, operation, old_values, new_values)
  values (
    new.id, auth.uid(), session_user::text,
    coalesce(nullif(current_setting('gm.op', true), ''), 'unspecified'),
    jsonb_build_object('total_amount', old.total_amount, 'delivery_fee', old.delivery_fee, 'paid_amount', old.paid_amount,
      'pending_balance_amount', old.pending_balance_amount, 'refunded_amount', old.refunded_amount, 'payment_status', old.payment_status),
    jsonb_build_object('total_amount', new.total_amount, 'delivery_fee', new.delivery_fee, 'paid_amount', new.paid_amount,
      'pending_balance_amount', new.pending_balance_amount, 'refunded_amount', new.refunded_amount, 'payment_status', new.payment_status)
  );
  return new;
end;
$$;

drop trigger if exists orders_audit_financial_change on public.orders;
create trigger orders_audit_financial_change
  after update on public.orders
  for each row
  when (old.total_amount is distinct from new.total_amount
        or old.delivery_fee is distinct from new.delivery_fee
        or old.paid_amount is distinct from new.paid_amount
        or old.pending_balance_amount is distinct from new.pending_balance_amount
        or old.refunded_amount is distinct from new.refunded_amount
        or old.payment_status is distinct from new.payment_status)
  execute function public.audit_order_financial_change();

create or replace function public.forbid_audit_rewrite()
returns trigger language plpgsql as $$
begin
  raise exception 'Журнал только для добавления записей';
end;
$$;
drop trigger if exists order_money_audit_no_update on public.order_money_audit;
create trigger order_money_audit_no_update before update or delete on public.order_money_audit
  for each row execute function public.forbid_audit_rewrite();
drop trigger if exists payment_events_no_rewrite on public.payment_events;
create trigger payment_events_no_rewrite before update or delete on public.payment_events
  for each row execute function public.forbid_audit_rewrite();

-- === Вспомогательное ===
create or replace function public.payment_log_event(
  p_attempt_id uuid, p_order_id uuid, p_source text, p_event text, p_dedupe_key text, p_details jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_id bigint;
begin
  insert into public.payment_events (attempt_id, order_id, source, event, dedupe_key, details)
  values (p_attempt_id, p_order_id, p_source, p_event, p_dedupe_key, p_details)
  on conflict (attempt_id, dedupe_key) where dedupe_key is not null do nothing
  returning id into v_id;
  return v_id is not null;
end;
$$;

create or replace function public.payment_attempt_json(a public.payment_attempts)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', a.id, 'order_id', a.order_id, 'provider', a.provider, 'kind', a.kind, 'method', a.method,
    'provider_order_number', a.provider_order_number, 'provider_order_id', a.provider_order_id,
    'amount_minor', a.amount_minor, 'currency', a.currency, 'status', a.status,
    'form_url', a.form_url, 'attempt_no', a.attempt_no, 'expires_at', a.expires_at,
    'last_checked_at', a.last_checked_at, 'error_code', a.error_code, 'error_message', a.error_message,
    'created_at', a.created_at
  )
$$;

-- === Данные заказа для платёжного модуля ===
create or replace function public.payment_get_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', v_order.id, 'order_number', v_order.order_number, 'profile_id', v_order.profile_id,
    'total_amount', v_order.total_amount, 'delivery_fee', v_order.delivery_fee,
    'paid_amount', v_order.paid_amount, 'paid_at', v_order.paid_at, 'refunded_amount', v_order.refunded_amount,
    'pending_balance_amount', v_order.pending_balance_amount,
    'order_status', v_order.order_status, 'payment_status', v_order.payment_status,
    'guest_email', v_order.guest_email, 'guest_phone', v_order.guest_phone,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name, 'unit_price', i.unit_price, 'quantity', i.quantity, 'subtotal', i.subtotal
      ) order by i.created_at, i.id)
      from public.order_items i where i.order_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.payment_get_attempt(
  p_attempt_id uuid default null,
  p_provider_order_id text default null,
  p_provider_order_number text default null,
  p_order_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_attempts%rowtype;
begin
  if p_attempt_id is not null then
    select * into v from public.payment_attempts where id = p_attempt_id;
  elsif p_provider_order_id is not null then
    select * into v from public.payment_attempts where provider_order_id = p_provider_order_id;
  elsif p_provider_order_number is not null then
    select * into v from public.payment_attempts where provider_order_number = p_provider_order_number;
  elsif p_order_id is not null then
    -- последняя по времени попытка заказа
    select * into v from public.payment_attempts where order_id = p_order_id order by attempt_no desc limit 1;
  else
    return null;
  end if;
  if not found then return null; end if;
  return public.payment_attempt_json(v);
end;
$$;

-- === Начало оплаты ===
-- Возвращает {attempt, reused}. Если у заказа уже есть живая попытка с тем же
-- способом и суммой — отдаёт её (двойное нажатие не создаёт второй платёж).
create or replace function public.payment_begin_attempt(
  p_order_id uuid, p_method text, p_provider text, p_session_secs integer default 1800
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_active public.payment_attempts%rowtype;
  v_new public.payment_attempts%rowtype;
  v_kind text;
  v_amount integer;
  v_no integer;
begin
  if p_method not in ('sbp', 'sberpay', 'card') then raise exception 'Неизвестный способ оплаты'; end if;
  if p_provider not in ('sberbank', 'mock') then raise exception 'Неизвестный платёжный провайдер'; end if;
  if p_session_secs is null or p_session_secs < 300 or p_session_secs > 86400 then
    raise exception 'Некорректный срок платёжной сессии';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Заказ не найден'; end if;
  if v_order.order_status = 'cancelled' then raise exception 'Заказ отменён — оплата невозможна'; end if;

  if v_order.payment_status in ('pending', 'failed', 'cancelled') then
    v_kind := 'full';
    v_amount := round(v_order.total_amount * 100)::integer;
  elsif v_order.payment_status = 'paid' and v_order.pending_balance_amount > 0
        and v_order.refunded_amount = 0 then
    -- Заказ увеличили уже после оплаты — клиент доплачивает разницу.
    v_kind := 'surcharge';
    v_amount := round(v_order.pending_balance_amount * 100)::integer;
  else
    raise exception 'Заказ не требует оплаты';
  end if;
  if v_amount <= 0 then raise exception 'Некорректная сумма заказа'; end if;

  -- Просроченные живые попытки закрываем (банк свои тоже закрыл по таймауту).
  update public.payment_attempts
     set status = 'expired', updated_at = now()
   where order_id = p_order_id and status in ('created', 'registered') and expires_at < now();

  -- Попытка, застрявшая в «created» (процесс упал до регистрации у банка),
  -- не должна блокировать заказ на весь срок сессии. Если банк всё же успел её
  -- создать и клиент оплатит — оплата подберётся сверкой по номеру заказа.
  update public.payment_attempts
     set status = 'failed', error_message = 'Регистрация у банка не завершена', updated_at = now()
   where order_id = p_order_id and status = 'created' and created_at < now() - interval '2 minutes';

  select * into v_active from public.payment_attempts
   where order_id = p_order_id and status in ('created', 'registered');
  if found then
    if v_active.method = p_method and v_active.amount_minor = v_amount
       and v_active.kind = v_kind and v_active.provider = p_provider then
      return jsonb_build_object('attempt', public.payment_attempt_json(v_active), 'reused', true);
    end if;
    -- Другой способ или сумма изменилась: старую заменяем. Она может ещё
    -- запоздало оплатиться — тогда это учтётся как переплата (см. apply_status).
    update public.payment_attempts set status = 'superseded', updated_at = now() where id = v_active.id;
    perform public.payment_log_event(v_active.id, p_order_id, 'system', 'superseded', null,
      jsonb_build_object('reason', 'new_attempt_requested'));
  end if;

  select coalesce(max(attempt_no), 0) + 1 into v_no from public.payment_attempts where order_id = p_order_id;

  insert into public.payment_attempts (
    order_id, provider, kind, method, provider_order_number, amount_minor, attempt_no, expires_at
  ) values (
    p_order_id, p_provider, v_kind, p_method,
    -- «GM1001-1»: короткий, читаемый в кабинете банка и уникальный.
    'GM' || v_order.order_number || '-' || v_no,
    v_amount, v_no, now() + make_interval(secs => p_session_secs)
  ) returning * into v_new;

  update public.orders set payment_method_choice = p_method where id = p_order_id;
  perform public.payment_log_event(v_new.id, p_order_id, 'system', 'attempt_created', null,
    jsonb_build_object('method', p_method, 'kind', v_kind, 'amount_minor', v_amount, 'provider', p_provider));

  return jsonb_build_object('attempt', public.payment_attempt_json(v_new), 'reused', false);
end;
$$;

create or replace function public.payment_attach_provider(
  p_attempt_id uuid, p_provider_order_id text, p_form_url text, p_payload jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_attempts%rowtype;
begin
  select * into v from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка оплаты не найдена'; end if;
  -- Идемпотентно: повторный вызов с тем же идентификатором ничего не ломает.
  if v.provider_order_id is not null and v.provider_order_id <> p_provider_order_id then
    raise exception 'У попытки уже другой идентификатор заказа в шлюзе';
  end if;
  update public.payment_attempts
     set provider_order_id = p_provider_order_id,
         form_url = coalesce(nullif(p_form_url, ''), form_url),
         provider_payload = coalesce(p_payload, provider_payload),
         status = case when status = 'created' then 'registered' else status end,
         updated_at = now()
   where id = p_attempt_id returning * into v;
  perform public.payment_log_event(v.id, v.order_id, 'system', 'registered', 'registered', null);
  return public.payment_attempt_json(v);
end;
$$;

create or replace function public.payment_register_failed(
  p_attempt_id uuid, p_code text, p_message text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_attempts%rowtype;
begin
  select * into v from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка оплаты не найдена'; end if;
  if v.status = 'created' then
    update public.payment_attempts
       set status = 'failed', error_code = p_code, error_message = left(p_message, 500), updated_at = now()
     where id = p_attempt_id returning * into v;
    perform public.payment_log_event(v.id, v.order_id, 'system', 'register_failed', null,
      jsonb_build_object('code', p_code, 'message', left(p_message, 500)));
  end if;
  return public.payment_attempt_json(v);
end;
$$;

-- === Применение подтверждённого статуса из шлюза ===
-- p_status — НОРМАЛИЗОВАННЫЙ ответ серверного getOrderStatusExtended (не тело
-- callback-уведомления):
--   state: 'created' | 'pending' | 'paid' | 'declined' | 'reversed' | 'expired'
--          | 'refunded' | 'unknown'
--   amount_minor, currency, provider_order_number, deposited_minor, refunded_minor
-- p_dedupe_key — ключ идемпотентности события (например, «dep:<состояние>:<сумма>»).
create or replace function public.payment_apply_status(
  p_attempt_id uuid, p_status jsonb, p_source text, p_dedupe_key text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.payment_attempts%rowtype;
  v_order public.orders%rowtype;
  v_state text := p_status->>'state';
  v_amount integer := nullif(p_status->>'amount_minor', '')::integer;
  v_refunded integer := coalesce(nullif(p_status->>'refunded_minor', '')::integer, 0);
  v_number text := p_status->>'provider_order_number';
  v_currency text := coalesce(p_status->>'currency', '643');
  v_fresh boolean;
  v_paid_amount numeric(10,2);
  v_outcome text := 'noop';
begin
  if p_source not in ('callback', 'poll', 'return', 'reconcile', 'admin', 'system') then
    raise exception 'Некорректный источник события';
  end if;

  perform set_config('gm.op', 'payment_apply_status', true);
  select * into v from public.payment_attempts where id = p_attempt_id;
  if not found then raise exception 'Попытка оплаты не найдена'; end if;
  -- Порядок блокировок везде один: заказ → попытка.
  select * into v_order from public.orders where id = v.order_id for update;
  select * into v from public.payment_attempts where id = p_attempt_id for update;

  update public.payment_attempts set last_checked_at = now() where id = v.id;

  v_fresh := public.payment_log_event(v.id, v.order_id, p_source, 'status:' || coalesce(v_state, 'null'),
    p_dedupe_key, p_status);
  if not v_fresh then
    -- Это же событие уже обработано (повтор уведомления банка).
    return jsonb_build_object('outcome', 'duplicate_event', 'attempt_status', v.status,
      'order_payment_status', v_order.payment_status, 'paid_now', false);
  end if;

  -- Сверка с тем, что мы регистрировали: номер заказа, валюта, сумма.
  if v_state in ('paid', 'refunded') then
    if (v_number is not null and v_number <> v.provider_order_number)
       or v_currency <> v.currency
       or v_amount is distinct from v.amount_minor then
      update public.payment_attempts
         set status = 'needs_review', error_message = 'Данные банка не совпали с заказом', updated_at = now()
       where id = v.id;
      perform public.payment_log_event(v.id, v.order_id, p_source, 'mismatch', null,
        jsonb_build_object('expected_amount', v.amount_minor, 'got_amount', v_amount,
                           'expected_number', v.provider_order_number, 'got_number', v_number,
                           'expected_currency', v.currency, 'got_currency', v_currency));
      return jsonb_build_object('outcome', 'mismatch', 'attempt_status', 'needs_review',
        'order_payment_status', v_order.payment_status, 'paid_now', false);
    end if;
  end if;

  if v_state = 'paid' then
    if v.status = 'paid' then
      v_outcome := 'noop';
    elsif v.status = 'needs_review' or v.status = 'paid_duplicate' then
      v_outcome := 'noop';
    elsif v.kind = 'surcharge' then
      update public.payment_attempts set status = 'paid', updated_at = now() where id = v.id;
      update public.orders
         set paid_amount = coalesce(paid_amount, total_amount) + (v_amount / 100.0),
             pending_balance_amount = greatest(
               total_amount - (coalesce(paid_amount, total_amount) + (v_amount / 100.0)), 0)
       where id = v.order_id;
      v_outcome := 'surcharge_paid';
    elsif v_order.payment_status = 'paid' then
      -- Заказ уже оплачен другой попыткой: эти деньги лишние — нужен возврат.
      update public.payment_attempts set status = 'paid_duplicate', updated_at = now() where id = v.id;
      perform public.payment_log_event(v.id, v.order_id, p_source, 'duplicate_payment', null,
        jsonb_build_object('amount_minor', v_amount));
      v_outcome := 'duplicate_payment';
    else
      v_paid_amount := v_amount / 100.0;
      if v_order.order_status = 'cancelled' then
        -- Запоздалое подтверждение по уже отменённому заказу: деньги реально
        -- получены — это фиксируем честно, но заказ в работу не идёт (Telegram
        -- не шлётся) и попадает в список «требует внимания» для возврата.
        perform public.payment_log_event(v.id, v.order_id, p_source, 'paid_after_cancel', null,
          jsonb_build_object('amount_minor', v_amount));
        v_outcome := 'paid_after_cancel';
      end if;
      update public.payment_attempts set status = 'paid', updated_at = now() where id = v.id;
      update public.orders
         set payment_status = 'paid',
             paid_at = now(),
             paid_amount = v_paid_amount,
             -- Если заказ успели изменить между регистрацией и оплатой — разница
             -- попадает в баланс (плюс — доплата, минус — возврат), как и в
             -- admin_update_order_items().
             pending_balance_amount = total_amount - v_paid_amount
       where id = v.order_id;
      if v_outcome <> 'paid_after_cancel' then v_outcome := 'paid'; end if;
    end if;

  elsif v_state = 'declined' then
    if v.status in ('created', 'registered', 'superseded') then
      update public.payment_attempts set status = 'failed', updated_at = now() where id = v.id;
      -- Заказ остаётся доступным для повторной оплаты; 'failed' — только если
      -- ещё не оплачен и нет другой живой попытки.
      if v_order.payment_status = 'pending'
         and not exists (select 1 from public.payment_attempts
                          where order_id = v.order_id and id <> v.id and status in ('created', 'registered')) then
        update public.orders set payment_status = 'failed' where id = v.order_id;
      end if;
      v_outcome := 'failed';
    end if;

  elsif v_state = 'expired' then
    if v.status in ('created', 'registered', 'superseded') then
      update public.payment_attempts set status = 'expired', updated_at = now() where id = v.id;
      v_outcome := 'expired';
    end if;

  elsif v_state = 'reversed' then
    if v.status = 'paid' then
      -- Отмена уже подтверждённой оплаты на стороне банка (например, из кабинета).
      update public.payment_attempts set status = 'cancelled', updated_at = now() where id = v.id;
      if v.kind = 'full' then
        update public.orders
           set payment_status = 'refunded', refunded_amount = paid_amount, pending_balance_amount = 0
         where id = v.order_id;
      end if;
      v_outcome := 'reversed_after_paid';
    elsif v.status in ('created', 'registered', 'superseded') then
      update public.payment_attempts set status = 'cancelled', updated_at = now() where id = v.id;
      v_outcome := 'cancelled';
    end if;

  elsif v_state = 'refunded' then
    -- Возврат, сделанный вне сайта (кабинет банка): синхронизируем сумму.
    -- Пока идёт наш собственный возврат, чужим его не считаем (иначе сумма
    -- учтётся дважды: здесь и в payment_finish_refund).
    if v.status = 'paid' and v.kind = 'full' and v_refunded > round(v_order.refunded_amount * 100)
       and not exists (select 1 from public.payment_refunds where order_id = v.order_id and status = 'requested') then
      update public.orders
         set refunded_amount = least(v_refunded / 100.0, coalesce(paid_amount, total_amount)),
             payment_status = case when v_refunded >= round(coalesce(paid_amount, total_amount) * 100)
                                   then 'refunded' else payment_status end
       where id = v.order_id;
      perform public.payment_log_event(v.id, v.order_id, p_source, 'external_refund_detected', null,
        jsonb_build_object('refunded_minor', v_refunded));
      v_outcome := 'external_refund';
    end if;
  end if;

  select * into v from public.payment_attempts where id = v.id;
  select * into v_order from public.orders where id = v.order_id;
  return jsonb_build_object('outcome', v_outcome, 'attempt_status', v.status,
    'order_payment_status', v_order.payment_status,
    'paid_now', v_outcome in ('paid', 'surcharge_paid', 'paid_after_cancel'));
end;
$$;

-- Зависшие попытки для сверки (cron/ручной запуск): живые и недавно заменённые.
create or replace function public.payment_stale_attempts(p_min_age_secs integer, p_limit integer default 50)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(public.payment_attempt_json(a) order by a.created_at), '[]'::jsonb)
  from (
    select * from public.payment_attempts
    where (status in ('created', 'registered', 'superseded')
           -- Закрытые по таймауту БЕЗ ответа банка (не отказ!): банк мог создать
           -- заказ, а клиент мог успеть заплатить — их тоже сверяем.
           or (status = 'failed' and provider_order_id is null and error_code is null))
      and created_at > now() - interval '3 days'
      and (last_checked_at is null or last_checked_at < now() - make_interval(secs => p_min_age_secs))
      and created_at < now() - make_interval(secs => p_min_age_secs)
    order by created_at
    limit greatest(p_limit, 1)
  ) a
$$;

-- === Возвраты ===
create or replace function public.payment_begin_refund(
  p_order_id uuid, p_amount_minor integer, p_reason text, p_actor uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_in_flight integer;
  v_refundable integer;
  v_refund public.payment_refunds%rowtype;
begin
  -- Вторая линия защиты: серверное действие уже проверило роль, но функция
  -- не должна полагаться только на это.
  if p_actor is null or not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'Возврат доступен только администратору';
  end if;
  if p_reason is null or trim(p_reason) = '' then raise exception 'Укажите причину возврата'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Некорректная сумма возврата'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Заказ не найден'; end if;
  if v_order.payment_status <> 'paid' then raise exception 'Возврат возможен только по оплаченному заказу'; end if;

  -- Возвращаем по платежу, который реально оплатил заказ (полному).
  select * into v_attempt from public.payment_attempts
   where order_id = p_order_id and status = 'paid' and kind = 'full'
   order by attempt_no desc limit 1;
  if not found then raise exception 'Не найден подтверждённый платёж по заказу'; end if;

  select coalesce(sum(amount_minor), 0) into v_in_flight
    from public.payment_refunds where order_id = p_order_id and status = 'requested';
  if v_in_flight > 0 then
    -- Результат предыдущего возврата ещё неизвестен: новый не начинаем, пока
    -- он не сверен с банком (иначе можно вернуть деньги дважды).
    raise exception 'Предыдущий возврат ещё обрабатывается — дождитесь сверки с банком';
  end if;
  v_refundable := v_attempt.amount_minor - round(v_order.refunded_amount * 100)::integer;
  if p_amount_minor > v_refundable then
    raise exception 'Сумма возврата превышает доступную (% ₽)', (v_refundable / 100.0)::numeric(10,2);
  end if;

  insert into public.payment_refunds (order_id, attempt_id, amount_minor, reason, requested_by, external_refund_id)
  values (p_order_id, v_attempt.id, p_amount_minor, trim(p_reason), p_actor, gen_random_uuid()::text)
  returning * into v_refund;

  perform public.payment_log_event(v_attempt.id, p_order_id, 'admin', 'refund_requested', null,
    jsonb_build_object('refund_id', v_refund.id, 'amount_minor', p_amount_minor, 'reason', trim(p_reason)));

  return jsonb_build_object(
    'refund_id', v_refund.id, 'external_refund_id', v_refund.external_refund_id,
    'amount_minor', v_refund.amount_minor, 'attempt_id', v_attempt.id,
    'provider', v_attempt.provider, 'provider_order_id', v_attempt.provider_order_id,
    'provider_order_number', v_attempt.provider_order_number);
end;
$$;

create or replace function public.payment_finish_refund(
  p_refund_id uuid, p_ok boolean, p_error text default null, p_payload jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.payment_refunds%rowtype;
  v_order public.orders%rowtype;
  v_paid_minor integer;
  v_new_refunded numeric(10,2);
begin
  perform set_config('gm.op', 'payment_finish_refund', true);
  select * into r from public.payment_refunds where id = p_refund_id;
  if not found then raise exception 'Возврат не найден'; end if;
  select * into v_order from public.orders where id = r.order_id for update;
  select * into r from public.payment_refunds where id = p_refund_id for update;

  -- Идемпотентно: завершённый возврат повторно не применяется.
  if r.status <> 'requested' then
    return jsonb_build_object('status', r.status, 'applied', false);
  end if;

  if p_ok then
    v_new_refunded := v_order.refunded_amount + (r.amount_minor / 100.0);
    v_paid_minor := round(coalesce(v_order.paid_amount, v_order.total_amount) * 100)::integer;
    update public.payment_refunds
       set status = 'succeeded', finished_at = now(), provider_payload = p_payload where id = r.id;
    update public.orders
       set refunded_amount = v_new_refunded,
           payment_status = case when round(v_new_refunded * 100) >= v_paid_minor then 'refunded' else payment_status end,
           -- Возврат переплаты закрывает «минусовой» баланс (заказ уменьшили после оплаты).
           pending_balance_amount = case when pending_balance_amount < 0
                                         then least(pending_balance_amount + (r.amount_minor / 100.0), 0)
                                         else pending_balance_amount end
     where id = r.order_id;
    perform public.payment_log_event(r.attempt_id, r.order_id, 'admin', 'refund_succeeded', null,
      jsonb_build_object('refund_id', r.id, 'amount_minor', r.amount_minor));
    return jsonb_build_object('status', 'succeeded', 'applied', true);
  else
    update public.payment_refunds
       set status = 'failed', finished_at = now(), error_message = left(p_error, 500), provider_payload = p_payload
     where id = r.id;
    perform public.payment_log_event(r.attempt_id, r.order_id, 'admin', 'refund_failed', null,
      jsonb_build_object('refund_id', r.id, 'error', left(p_error, 500)));
    return jsonb_build_object('status', 'failed', 'applied', true);
  end if;
end;
$$;

-- Незавершённые возвраты (процесс упал между «запросили» и «банк ответил»):
-- повторяются с ТЕМ ЖЕ external_refund_id, поэтому банк не вернёт деньги дважды.
create or replace function public.payment_pending_refunds(p_min_age_secs integer default 120)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'refund_id', r.id, 'external_refund_id', r.external_refund_id, 'amount_minor', r.amount_minor,
    'provider', a.provider, 'provider_order_id', a.provider_order_id, 'order_id', r.order_id
  ) order by r.created_at), '[]'::jsonb)
  from public.payment_refunds r join public.payment_attempts a on a.id = r.attempt_id
  where r.status = 'requested' and r.created_at < now() - make_interval(secs => p_min_age_secs)
$$;

-- Что требует решения человека: платежи с расхождениями, дубли, оплата по
-- отменённым заказам, зависшие и неудавшиеся возвраты, отрицательный баланс.
create or replace function public.payment_attention_list()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by (x->>'at') desc), '[]'::jsonb) from (
    select jsonb_build_object('order_id', a.order_id, 'order_number', o.order_number, 'reason', 'needs_review',
             'text', 'Данные банка не совпали с заказом — проверьте платёж вручную', 'at', a.updated_at) x
      from public.payment_attempts a join public.orders o on o.id = a.order_id where a.status = 'needs_review'
    union all
    select jsonb_build_object('order_id', a.order_id, 'order_number', o.order_number, 'reason', 'duplicate',
             'text', 'Получена повторная оплата — нужен возврат лишней суммы', 'at', a.updated_at)
      from public.payment_attempts a join public.orders o on o.id = a.order_id where a.status = 'paid_duplicate'
    union all
    select jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'reason', 'paid_cancelled',
             'text', 'Заказ отменён, но оплачен — нужен возврат', 'at', o.paid_at)
      from public.orders o where o.order_status = 'cancelled' and o.payment_status = 'paid'
    union all
    select jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'reason', 'overpaid',
             'text', 'Заказ уменьшили после оплаты — нужно вернуть разницу', 'at', o.paid_at)
      from public.orders o where o.payment_status = 'paid' and o.pending_balance_amount < 0
    union all
    select jsonb_build_object('order_id', r.order_id, 'order_number', o.order_number, 'reason', 'refund_pending',
             'text', 'Возврат не подтверждён банком — идёт сверка', 'at', r.created_at)
      from public.payment_refunds r join public.orders o on o.id = r.order_id
      where r.status = 'requested' and r.created_at < now() - interval '5 minutes'
    union all
    select jsonb_build_object('order_id', r.order_id, 'order_number', o.order_number, 'reason', 'refund_failed',
             'text', 'Банк отклонил возврат: ' || coalesce(r.error_message, ''), 'at', r.finished_at)
      from public.payment_refunds r join public.orders o on o.id = r.order_id
      where r.status = 'failed' and r.created_at > now() - interval '14 days'
  ) t
$$;

-- Сводка для админки по заказу.
create or replace function public.payment_order_summary(p_order_id uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'attempts', coalesce((select jsonb_agg(public.payment_attempt_json(a) order by a.attempt_no)
                          from public.payment_attempts a where a.order_id = p_order_id), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', r.id, 'amount_minor', r.amount_minor, 'status', r.status, 'reason', r.reason,
                  'created_at', r.created_at, 'error_message', r.error_message) order by r.created_at)
                from public.payment_refunds r where r.order_id = p_order_id), '[]'::jsonb)
  )
$$;

-- === Права на функции: только service_role ===
revoke all on function public.payment_log_event(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.payment_get_order(uuid) from public, anon, authenticated;
revoke all on function public.payment_get_attempt(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.payment_begin_attempt(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.payment_attach_provider(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.payment_register_failed(uuid, text, text) from public, anon, authenticated;
revoke all on function public.payment_apply_status(uuid, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.payment_stale_attempts(integer, integer) from public, anon, authenticated;
revoke all on function public.payment_begin_refund(uuid, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.payment_finish_refund(uuid, boolean, text, jsonb) from public, anon, authenticated;
revoke all on function public.payment_pending_refunds(integer) from public, anon, authenticated;
revoke all on function public.payment_order_summary(uuid) from public, anon, authenticated;
revoke all on function public.payment_attention_list() from public, anon, authenticated;

grant execute on function public.payment_log_event(uuid, uuid, text, text, text, jsonb) to service_role;
grant execute on function public.payment_get_order(uuid) to service_role;
grant execute on function public.payment_get_attempt(uuid, text, text, uuid) to service_role;
grant execute on function public.payment_begin_attempt(uuid, text, text, integer) to service_role;
grant execute on function public.payment_attach_provider(uuid, text, text, jsonb) to service_role;
grant execute on function public.payment_register_failed(uuid, text, text) to service_role;
grant execute on function public.payment_apply_status(uuid, jsonb, text, text) to service_role;
grant execute on function public.payment_stale_attempts(integer, integer) to service_role;
grant execute on function public.payment_begin_refund(uuid, integer, text, uuid) to service_role;
grant execute on function public.payment_finish_refund(uuid, boolean, text, jsonb) to service_role;
grant execute on function public.payment_pending_refunds(integer) to service_role;
grant execute on function public.payment_order_summary(uuid) to service_role;
grant execute on function public.payment_attention_list() to service_role;

-- === Telegram: уведомление о НОВОМ ОПЛАЧЕННОМ заказе ===
-- Отправляется ровно в момент перехода payment_status → 'paid' (колонка
-- меняется только серверным подтверждением банка, см. триггер защиты), поэтому
-- повторные уведомления банка и повторные опросы дубликатов не создают: при
-- повторе переход уже не происходит. Отменённые заказы не уведомляем (деньги
-- пришли на отменённый заказ — это случай для возврата, а не для кухни).
-- Edge-функция telegram-notify уже умеет форматировать это событие.
-- Адрес и anon-ключ те же, что у триггера бронирований (20260822090000);
-- для нового стека (Yandex Cloud) значения подставляет deploy/sql/telegram-webhook.sql.template.
create extension if not exists pg_net;

create or replace function public.notify_telegram_on_order_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://rqiqqeuqjgvlvngdhlhj.supabase.co/functions/v1/telegram-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJxaXFxZXVxamd2bHZuZ2RobGhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU1NjM3MzQsImV4cCI6MjEwMTEzOTczNH0.I-Ywl6BNWlJEr2ry908OdAmM4bp6RWpngXI9u4ty2G8'
    ),
    body := jsonb_build_object(
      'type', 'UPDATE',
      'table', TG_TABLE_NAME,
      'schema', TG_TABLE_SCHEMA,
      'record', to_jsonb(NEW),
      'old_record', to_jsonb(OLD)
    )
  );
  return NEW;
end;
$$;

drop trigger if exists orders_telegram_notify_paid on public.orders;
create trigger orders_telegram_notify_paid
after update of payment_status on public.orders
for each row
when (old.payment_status is distinct from 'paid' and new.payment_status = 'paid' and new.order_status <> 'cancelled')
execute function public.notify_telegram_on_order_paid();
