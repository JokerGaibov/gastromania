-- Откат миграции 20261230100000_sberbank_payments.sql.
-- ВНИМАНИЕ: удаляет журнал платежей и возвратов. Выполнять только до приёма
-- реальных платежей либо после выгрузки этих таблиц в резервную копию.
drop trigger if exists orders_guard_financial_fields on public.orders;
drop trigger if exists orders_audit_financial_change on public.orders;
drop function if exists public.guard_order_financial_fields();
drop function if exists public.audit_order_financial_change();
drop function if exists public.forbid_audit_rewrite() cascade;
drop function if exists public.payment_attention_list();
drop table if exists public.order_money_audit;
drop trigger if exists orders_telegram_notify_paid on public.orders;
drop function if exists public.notify_telegram_on_order_paid();
drop trigger if exists orders_guard_payment_fields on public.orders;
drop function if exists public.guard_order_payment_fields();
drop function if exists public.payment_order_summary(uuid);
drop function if exists public.payment_pending_refunds(integer);
drop function if exists public.payment_finish_refund(uuid, boolean, text, jsonb);
drop function if exists public.payment_begin_refund(uuid, integer, text, uuid);
drop function if exists public.payment_stale_attempts(integer, integer);
drop function if exists public.payment_apply_status(uuid, jsonb, text, text);
drop function if exists public.payment_register_failed(uuid, text, text);
drop function if exists public.payment_attach_provider(uuid, text, text, jsonb);
drop function if exists public.payment_begin_attempt(uuid, text, text, integer);
drop function if exists public.payment_get_attempt(uuid, text, text, uuid);
drop function if exists public.payment_get_order(uuid);
drop function if exists public.payment_attempt_json(public.payment_attempts);
drop function if exists public.payment_log_event(uuid, uuid, text, text, text, jsonb);
drop table if exists public.payment_refunds;
drop table if exists public.payment_events;
drop table if exists public.payment_attempts;
alter table public.orders drop constraint if exists orders_payment_method_choice_check;
alter table public.orders drop constraint if exists orders_refunded_amount_check;
alter table public.orders drop column if exists payment_method_choice;
alter table public.orders drop column if exists refunded_amount;
