// Автотесты платёжного модуля. Запуск: npm run test:payments
//
// ЧТО ЭТО ТАКОЕ: SQL-часть проверяется на НАСТОЯЩЕЙ миграции
// 20261230100000_sberbank_payments.sql (локальный Postgres в WASM — PGlite);
// банк подменяет MOCK-провайдер и фальшивый fetch для клиента Сбербанка.
// Это НЕ тесты реального шлюза Сбербанка: тестовых реквизитов мерчанта у
// проекта нет. Совместимость с шлюзом проверяется только по его документации.

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PaymentStore } from "./store.ts";
import { MockProvider } from "./mock/provider.ts";
import { SberbankProvider } from "./sberbank/provider.ts";
import { mapSberStatus } from "./sberbank/mapping.ts";
import { buildOrderBundle } from "./sberbank/fiscal.ts";
import { loadPaymentsConfig, ConfigError, productionReadinessIssues } from "./config.ts";
import { addTokenToCookie, canAccessOrder, issueAccessToken, verifyAccessToken } from "./access.ts";
import { rubToMinor, minorToRub } from "./money.ts";
import { handleCallback, reconcile, refundOrder, startPayment, syncAttempt, publicState, settleUnknownRefund, PaymentError, type Deps } from "./service.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const CUSTOMER = "00000000-0000-0000-0000-0000000000c1";

let db: PGlite;
let seq = 0;

const config = {
  provider: "mock" as const,
  methods: ["sbp", "sberpay", "card"] as ("sbp" | "sberpay" | "card")[],
  siteOrigin: "https://example.test",
  sessionTimeoutSecs: 1800,
  callbackToken: "t".repeat(32),
  accessSecret: "a".repeat(40),
};

async function rpc(fn: string, args: Record<string, unknown>) {
  const keys = Object.keys(args);
  const params = keys.map((k, i) => `${k} => $${i + 1}${k === "p_status" || k === "p_payload" ? "::jsonb" : ""}`).join(", ");
  const vals = keys.map((k) => (k === "p_status" || k === "p_payload") && args[k] !== null ? JSON.stringify(args[k]) : args[k]);
  const r = await db.query<{ v: unknown }>(`select public.${fn}(${params}) as v`, vals);
  return r.rows[0].v;
}

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    create schema auth; create schema net;
    create function auth.role() returns text language sql as $$ select current_setting('test.role', true) $$;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language plpgsql as $$
      begin insert into public.tg_log(body) values (body); return 1; end $$;
    create schema if not exists public;
    create table public.tg_log (id serial, body jsonb);
    create table public.profiles (id uuid primary key, role text not null default 'customer');
    create function public.is_admin() returns boolean language sql as $$ select false $$;
    create sequence public.order_number_seq start 1001;
    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      order_number integer not null default nextval('public.order_number_seq'),
      total_amount numeric(10,2) not null, delivery_fee numeric(10,2) not null default 0,
      order_status text not null default 'new', payment_status text not null default 'pending',
      paid_at timestamptz, paid_amount numeric(10,2), pending_balance_amount numeric(10,2) not null default 0,
      guest_email text, guest_phone text, profile_id uuid
    );
    create table public.order_items (
      id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
      name text not null, unit_price numeric(10,2) not null, quantity integer not null, subtotal numeric(10,2) not null,
      created_at timestamptz not null default now()
    );
    create function public.guard_order_payment_status_change() returns trigger language plpgsql as $$
      begin
        if (new.payment_status is distinct from old.payment_status or new.paid_at is distinct from old.paid_at)
           and auth.role() is distinct from 'service_role' then raise exception 'guard'; end if;
        return new;
      end $$;
    create trigger orders_guard_payment_status before update on public.orders
      for each row execute function public.guard_order_payment_status_change();
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant all on public.orders, public.order_items, public.profiles, public.tg_log to authenticated, service_role;
    grant all on all sequences in schema public to authenticated, service_role;
    insert into public.profiles values ('${ADMIN}','admin'), ('${CUSTOMER}','customer');
  `);
  // pg_net в PGlite недоступен — подменён заглушкой net.http_post выше.
  const sql = readFileSync(new URL("../../supabase/migrations/20261230100000_sberbank_payments.sql", import.meta.url), "utf8")
    .replace("create extension if not exists pg_net;", "");
  await db.exec(sql);
  await db.exec(`
    -- имитация admin_update_order_items: security definer функция владельца
    create function public.test_admin_edit(p_id uuid, p_total numeric) returns void language plpgsql security definer set search_path = public as $$
      begin update public.orders set total_amount = p_total where id = p_id; end $$;
    grant execute on function public.test_admin_edit(uuid, numeric) to authenticated;
  `);
  await db.exec(`set test.role = 'service_role'`);
});

async function newOrder(total = 1000, delivery = 0) {
  const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  await db.query(`insert into public.orders (id, total_amount, delivery_fee, guest_email) values ($1,$2,$3,'a@b.c')`, [id, total, delivery]);
  await db.query(`insert into public.order_items (order_id, name, unit_price, quantity, subtotal) values ($1,'Пицца',$2,1,$2)`, [id, total - delivery]);
  return id;
}
function deps(): Deps & { mock: MockProvider; store: PaymentStore } {
  const mock = new MockProvider();
  return { store: new PaymentStore(rpc), provider: mock, config, mock };
}
const orderRow = async (id: string) => (await db.query<Record<string, unknown>>(`select * from public.orders where id=$1`, [id])).rows[0];
const tgCount = async () => (await db.query<{ c: number }>(`select count(*)::int c from public.tg_log`)).rows[0].c;

test("деньги: копейки без ошибок плавающей точки", () => {
  assert.equal(rubToMinor(19.99), 1999);
  assert.equal(rubToMinor("1234.5"), 123450);
  assert.equal(minorToRub(105), "1.05");
  assert.throws(() => rubToMinor("abc"));
});

test("успешная оплата: заказ оплачен только после серверной сверки, Telegram ровно один раз", async () => {
  const d = deps();
  const orderId = await newOrder(1500);
  const tg0 = await tgCount();
  const res = await startPayment(d, { orderId, method: "sbp" });
  assert.equal(res.attempt.amount_minor, 150000); // сумма взята из БД
  assert.equal((await orderRow(orderId)).payment_status, "pending");
  d.mock.setState(res.attempt.provider_order_id!, "paid");
  const cb = await handleCallback(d, config.callbackToken, { mdOrder: res.attempt.provider_order_id!, orderNumber: res.attempt.provider_order_number });
  assert.equal(cb.http, 200);
  assert.equal(cb.result, "paid");
  const o = await orderRow(orderId);
  assert.equal(o.payment_status, "paid");
  assert.equal(Number(o.paid_amount), 1500);
  assert.equal(await tgCount(), tg0 + 1);
});

test("повторные уведомления идемпотентны: ни дублей оплаты, ни дублей Telegram", async () => {
  const d = deps();
  const orderId = await newOrder(800);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  const tg0 = await tgCount();
  for (let i = 0; i < 5; i++) await handleCallback(d, config.callbackToken, { mdOrder: attempt.provider_order_id! });
  assert.equal(await tgCount(), tg0 + 1);
  const ev = await db.query<{ c: number }>(`select count(*)::int c from public.payment_events where attempt_id=$1 and event='status:paid'`, [attempt.id]);
  assert.equal(ev.rows[0].c, 1);
});

test("callback с неверным токеном отклоняется и банк не опрашивается; неизвестный заказ не раскрывается", async () => {
  const d = deps();
  const bad = await handleCallback(d, "x".repeat(32), { mdOrder: "mock-1" });
  assert.equal(bad.http, 403);
  assert.equal((await handleCallback(d, null, { mdOrder: "mock-1" })).http, 403);
  const unknown = await handleCallback(d, config.callbackToken, { mdOrder: "нет-такого" });
  assert.equal(unknown.http, 200);
  assert.equal(unknown.result, "ignored");
});

test("поддельное уведомление «оплачено» без оплаты в банке заказ не оплачивает", async () => {
  const d = deps();
  const orderId = await newOrder(700);
  const { attempt } = await startPayment(d, { orderId, method: "sbp" });
  // банк считает платёж неоплаченным; в теле уведомления написано «approved/deposited»
  await handleCallback(d, config.callbackToken, { mdOrder: attempt.provider_order_id!, operation: "deposited", status: 1 });
  assert.equal((await orderRow(orderId)).payment_status, "pending");
});

test("подмена суммы: банк сообщает другую сумму → заказ НЕ оплачен, платёж на ручную проверку", async () => {
  const d = deps();
  const orderId = await newOrder(2000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  d.mock.overrideAmount = 100; // 1 ₽ вместо 20 ₽
  const r = await syncAttempt(d, attempt, "poll");
  assert.equal(r?.outcome, "mismatch");
  assert.equal((await orderRow(orderId)).payment_status, "pending");
  const a = await d.store.getAttempt({ attemptId: attempt.id });
  assert.equal(a?.status, "needs_review");
  assert.equal((await publicState(d.store, orderId)).kind, "review");
});

test("двойное нажатие «Оплатить»: одна попытка и одна регистрация в банке", async () => {
  const d = deps();
  const orderId = await newOrder(900);
  const [a, b] = await Promise.all([startPayment(d, { orderId, method: "sbp" }), startPayment(d, { orderId, method: "sbp" })]);
  assert.equal(a.attempt.id, b.attempt.id);
  assert.equal(d.mock.registerCalls, 1);
  const n = await db.query<{ c: number }>(`select count(*)::int c from public.payment_attempts where order_id=$1`, [orderId]);
  assert.equal(n.rows[0].c, 1);
});

test("смена способа заменяет старую попытку; запоздалая оплата старой → пометка дубля, не двойная оплата", async () => {
  const d = deps();
  const orderId = await newOrder(600);
  const first = await startPayment(d, { orderId, method: "sbp" });
  const second = await startPayment(d, { orderId, method: "card" });
  assert.notEqual(first.attempt.id, second.attempt.id);
  d.mock.setState(second.attempt.provider_order_id!, "paid");
  await syncAttempt(d, second.attempt, "poll");
  d.mock.setState(first.attempt.provider_order_id!, "paid");
  const r = await syncAttempt(d, first.attempt, "poll");
  assert.equal(r?.outcome, "duplicate_payment");
  assert.equal(Number((await orderRow(orderId)).paid_amount), 600);
  assert.equal((await d.store.getAttempt({ attemptId: first.attempt.id }))?.status, "paid_duplicate");
});

test("неуспешная оплата: попытка failed, заказ доступен для повторной оплаты", async () => {
  const d = deps();
  const orderId = await newOrder(500);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "declined");
  await syncAttempt(d, attempt, "poll");
  assert.equal((await orderRow(orderId)).payment_status, "failed");
  assert.equal((await publicState(d.store, orderId)).kind, "failed");
  const again = await startPayment(d, { orderId, method: "sbp" });
  assert.equal(again.attempt.attempt_no, 2);
});

test("ошибка регистрации у банка закрывает попытку и не оставляет «зависшей»", async () => {
  const d = deps();
  const orderId = await newOrder(500);
  d.mock.failNextRegister = true;
  await assert.rejects(() => startPayment(d, { orderId, method: "card" }));
  const a = await d.store.getAttempt({ orderId });
  assert.equal(a?.status, "failed");
  await startPayment(d, { orderId, method: "card" }); // повторная попытка возможна
});

test("истечение срока платежа: попытка expired, можно начать заново", async () => {
  const d = deps();
  const orderId = await newOrder(500);
  const { attempt } = await startPayment(d, { orderId, method: "sbp" });
  await db.query(`update public.payment_attempts set expires_at = now() - interval '1 minute' where id=$1`, [attempt.id]);
  const r = await syncAttempt(d, { ...attempt, expires_at: new Date(Date.now() - 60_000).toISOString() }, "reconcile");
  assert.equal(r?.outcome, "expired");
  assert.equal((await publicState(d.store, orderId)).kind, "expired");
});

test("сверка зависших: оплаченный в банке, но пропущенный уведомлением платёж подхватывается", async () => {
  const d = deps();
  const orderId = await newOrder(450);
  const { attempt } = await startPayment(d, { orderId, method: "sbp" });
  d.mock.setState(attempt.provider_order_id!, "paid"); // уведомление «потерялось»
  await db.query(`update public.payment_attempts set created_at = now() - interval '10 minutes' where id=$1`, [attempt.id]);
  const out = await reconcile(d, 60);
  assert.ok(out.changed >= 1);
  assert.equal((await orderRow(orderId)).payment_status, "paid");
});

test("полный возврат: статус refunded, сумма и идемпотентность по externalRefundId", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  await refundOrder(d, { orderId, reason: "Блюдо недоступно", actorId: ADMIN });
  const o = await orderRow(orderId);
  assert.equal(o.payment_status, "refunded");
  assert.equal(Number(o.refunded_amount), 1000);
  // повторный возврат невозможен
  await assert.rejects(() => refundOrder(d, { orderId, reason: "ещё", actorId: ADMIN }));
});

test("частичный возврат: заказ остаётся оплаченным, нельзя вернуть больше оплаченного", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  await refundOrder(d, { orderId, amountMinor: 30000, reason: "Нет одной позиции", actorId: ADMIN });
  let o = await orderRow(orderId);
  assert.equal(o.payment_status, "paid");
  assert.equal(Number(o.refunded_amount), 300);
  await assert.rejects(() => refundOrder(d, { orderId, amountMinor: 80000, reason: "слишком много", actorId: ADMIN }));
  await refundOrder(d, { orderId, amountMinor: 70000, reason: "остаток", actorId: ADMIN });
  o = await orderRow(orderId);
  assert.equal(o.payment_status, "refunded");
});

test("повтор возврата с тем же ключом у банка не списывает дважды (mock повторяет контракт externalRefundId)", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  const t = await d.store.beginRefund(orderId, 40000, "тест", ADMIN);
  const args = { providerOrderId: attempt.provider_order_id!, amountMinor: 40000, mode: "refund" as const, externalRefundId: t.external_refund_id };
  await d.provider.refund(args);
  await d.provider.refund(args);
  assert.equal(d.mock.orders.get(attempt.provider_order_id!)!.refunded, 40000);
  // сверка завершает «зависший» возврат один раз
  await db.query(`update public.payment_refunds set created_at = now() - interval '10 minutes' where id=$1`, [t.refund_id]);
  await reconcile(d, 60);
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 400);
  await reconcile(d, 60);
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 400);
});

test("возврат — только администратору (проверка и на уровне БД)", async () => {
  const d = deps();
  const orderId = await newOrder(300);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  await assert.rejects(() => refundOrder(d, { orderId, reason: "x", actorId: CUSTOMER }), /только администратору/);
});

test("доплата после увеличения оплаченного заказа и возврат переплаты", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  // админ увеличил заказ (как admin_update_order_items): баланс +200
  await db.query(`update public.orders set total_amount=1200, pending_balance_amount=200 where id=$1`, [orderId]);
  const st = await publicState(d.store, orderId);
  assert.deepEqual(st, { kind: "payable", amountMinor: 20000, surcharge: true });
  const sur = await startPayment(d, { orderId, method: "sbp" });
  assert.equal(sur.attempt.kind, "surcharge");
  assert.equal(sur.attempt.amount_minor, 20000);
  d.mock.setState(sur.attempt.provider_order_id!, "paid");
  await syncAttempt(d, sur.attempt, "poll");
  const o = await orderRow(orderId);
  assert.equal(Number(o.paid_amount), 1200);
  assert.equal(Number(o.pending_balance_amount), 0);
});

test("клиентские роли не могут менять платёжные поля и читать платёжные таблицы", async () => {
  const orderId = await newOrder(100);
  await db.exec(`set test.role = 'authenticated'`);
  await assert.rejects(() => db.query(`update public.orders set refunded_amount = 5 where id=$1`, [orderId]), /Платёжные поля/);
  await assert.rejects(() => db.query(`update public.orders set payment_status='paid' where id=$1`, [orderId]), /guard/);
  // Платёжные функции и таблицы недоступны ролям клиента (только service_role).
  for (const fn of ["payment_begin_attempt(uuid,text,text,integer)", "payment_apply_status(uuid,jsonb,text,text)", "payment_begin_refund(uuid,integer,text,uuid)"]) {
    for (const r of ["anon", "authenticated"]) {
      const q = await db.query<{ ok: boolean }>(`select has_function_privilege('${r}', 'public.${fn}', 'execute') ok`);
      assert.equal(q.rows[0].ok, false, `${r} не должен вызывать ${fn}`);
    }
  }
  for (const t of ["payment_attempts", "payment_events", "payment_refunds"]) {
    for (const priv of ["insert", "update", "delete"]) {
      const q = await db.query<{ ok: boolean }>(`select has_table_privilege('authenticated', 'public.${t}', '${priv}') ok`);
      assert.equal(q.rows[0].ok, false);
    }
  }
  await db.exec(`set test.role = 'service_role'`);
});

test("отменённый заказ нельзя оплатить; paid-триггер не шлёт Telegram по отменённому", async () => {
  const d = deps();
  const orderId = await newOrder(100);
  await db.query(`update public.orders set order_status='cancelled' where id=$1`, [orderId]);
  await assert.rejects(() => startPayment(d, { orderId, method: "sbp" }), /отменён/);
});

// ── Клиент и провайдер Сбербанка на подменённом fetch ─────────────────────

const sberCfg = {
  ...config,
  provider: "sberbank" as const,
  env: "test" as const,
  baseUrl: "https://ecomtest.sberbank.ru",
  userName: "test-api",
  password: "secret-pass",
  fiscal: null,
};
function fakeFetch(handler: (url: string, body: Record<string, unknown>) => unknown) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const f = async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    return { ok: true, status: 200, text: async () => JSON.stringify(handler(url, body)) };
  };
  return { f: f as never, calls };
}

test("Сбербанк: register.do — путь, авторизация, копейки, СБП-параметры, без null", async () => {
  const { f, calls } = fakeFetch(() => ({ errorCode: "0", orderId: "uuid-1", formUrl: "https://bank/pay" }));
  const p = new SberbankProvider(sberCfg, f);
  const res = await p.register({
    orderNumber: "GM1001-1", amountMinor: 150050, method: "sbp", returnUrl: "https://s/ok", failUrl: "https://s/fail",
    callbackUrl: "https://s/cb?token=x", description: "Заказ", sessionTimeoutSecs: 1800, email: undefined,
  });
  assert.equal(res.formUrl, "https://bank/pay");
  const c = calls[0];
  assert.equal(c.url, "https://ecomtest.sberbank.ru/ecomm/gw/partner/api/v1/register.do");
  assert.equal(c.body.userName, "test-api");
  assert.equal(c.body.amount, 150050);
  assert.equal(c.body.currency, "643");
  assert.deepEqual(c.body.jsonParams, { qrType: "DYNAMIC_QR_SBP", "sbp.scenario": "C2B" });
  assert.ok(!("email" in c.body) && !("orderBundle" in c.body));
});

test("Сбербанк: ошибка шлюза не раскрывает пароль; errorCode 2 — повторяемая", async () => {
  const { f } = fakeFetch(() => ({ errorCode: "2", errorMessage: "Временная недоступность" }));
  const p = new SberbankProvider(sberCfg, f);
  await assert.rejects(() => p.getStatus({ providerOrderId: "x" }), (e: Error & { retryable?: boolean }) => e.retryable === true && !e.message.includes("secret-pass"));
});

test("Сбербанк: маппинг статусов getOrderStatusExtended", () => {
  assert.equal(mapSberStatus({ orderStatus: 2, amount: 100 }).state, "paid");
  assert.equal(mapSberStatus({ orderStatus: 0 }).state, "created");
  assert.equal(mapSberStatus({ orderStatus: 5 }).state, "pending");
  assert.equal(mapSberStatus({ orderStatus: 1 }).state, "pending"); // холд ≠ оплата
  assert.equal(mapSberStatus({ orderStatus: 6 }).state, "declined");
  assert.equal(mapSberStatus({ orderStatus: 3 }).state, "reversed");
  assert.equal(mapSberStatus({ orderStatus: 4 }).state, "refunded");
  const raw = mapSberStatus({ orderStatus: 2, cardAuthInfo: { maskedPan: "220220**1234" } }).raw!;
  assert.ok(!JSON.stringify(raw).includes("220220"), "маска карты не попадает в журнал");
});

test("Сбербанк: refund.do с externalRefundId; reverse.do без него", async () => {
  const { f, calls } = fakeFetch(() => ({ errorCode: "0" }));
  const p = new SberbankProvider(sberCfg, f);
  await p.refund({ providerOrderId: "o1", amountMinor: 5000, mode: "refund", externalRefundId: "ext-1" });
  await p.refund({ providerOrderId: "o1", amountMinor: 5000, mode: "reverse", externalRefundId: "ext-2" });
  assert.ok(calls[0].url.endsWith("/refund.do"));
  assert.deepEqual(calls[0].body.jsonParams, { externalRefundId: "ext-1" });
  assert.ok(calls[1].url.endsWith("/reverse.do"));
  assert.ok(!("jsonParams" in calls[1].body));
});

test("фискализация: чек строится только из явных параметров и сходится с суммой", () => {
  const fiscal = {
    ffdVersion: "1.2" as const, sno: "usn_income" as const, inn: "7700000000", companyEmail: "x@y.z", paymentAddress: "site",
    taxTypeItems: 0, taxTypeDelivery: 0, paymentObjectItems: "commodity" as const, paymentObjectDelivery: "service" as const,
  };
  const lines = [
    { name: "Пицца", quantity: 2, unitPriceMinor: 50000, amountMinor: 100000, kind: "item" as const },
    { name: "Доставка", quantity: 1, unitPriceMinor: 10000, amountMinor: 10000, kind: "delivery" as const },
  ];
  const b = buildOrderBundle(fiscal, lines, 110000);
  assert.equal(b.cartItems.items.length, 2);
  assert.equal(b.cartItems.items[1].paymentObject, "4");
  assert.throws(() => buildOrderBundle(fiscal, lines, 99999));
});

test("конфигурация: боевой контур закрыт без явного разрешения, mock запрещён в production, фискализация не выдумывается", () => {
  const base = { PAYMENT_CALLBACK_TOKEN: "t".repeat(30), PAYMENT_ACCESS_SECRET: "s".repeat(40) };
  assert.equal(loadPaymentsConfig({}).provider, "off");
  assert.throws(() => loadPaymentsConfig({ ...base, PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "production", SBER_PROD_USERNAME: "u", SBER_PROD_PASSWORD: "p" }), ConfigError);
  assert.throws(() => loadPaymentsConfig({ ...base, PAYMENTS_PROVIDER: "mock", NODE_ENV: "production" }), ConfigError);
  assert.throws(() => loadPaymentsConfig({ ...base, PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "test" }), ConfigError); // нет логина
  assert.throws(
    () => loadPaymentsConfig({ ...base, PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "test", SBER_TEST_USERNAME: "u", SBER_TEST_PASSWORD: "p", PAYMENT_FISCAL_MODE: "sberbank" }),
    ConfigError,
  );
  const ok = loadPaymentsConfig({ ...base, PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "test", SBER_TEST_USERNAME: "u", SBER_TEST_PASSWORD: "p", PAYMENT_METHODS: "card,sbp" });
  assert.equal(ok.provider, "sberbank");
  if (ok.provider === "sberbank") {
    assert.deepEqual(ok.methods, ["sbp", "card"]); // порядок фиксирован: СБП → SberPay → карта
    assert.equal(ok.baseUrl, "https://ecomtest.sberbank.ru");
    assert.equal(ok.fiscal, null);
    assert.equal(ok.siteOrigin, "https://xn--80aahwshepik3m.xn--80adxhks");
  }
});

// ── Дополнительный security-аудит ─────────────────────────────────────────

test("доступ к заказу: UUID не заменяет авторизацию (владелец, админ, подписанный гостевой токен)", () => {
  const secret = "k".repeat(40);
  const order = { id: "11111111-1111-4111-8111-111111111111", profile_id: "u-owner" };
  const other = "22222222-2222-4222-8222-222222222222";
  const base = { order, userId: null, isAdmin: false, cookieValue: undefined, secret };
  assert.equal(canAccessOrder(base), false, "знание UUID без токена не даёт доступа");
  assert.equal(canAccessOrder({ ...base, userId: "u-stranger" }), false, "чужой вошедший клиент");
  assert.equal(canAccessOrder({ ...base, userId: "u-owner" }), true, "владелец");
  assert.equal(canAccessOrder({ ...base, isAdmin: true }), true, "администратор");
  const tok = issueAccessToken(secret, order.id);
  assert.equal(canAccessOrder({ ...base, cookieValue: tok }), true, "гость с токеном");
  assert.equal(canAccessOrder({ ...base, order: { id: other, profile_id: null }, cookieValue: tok }), false, "токен привязан к другому заказу");
  assert.equal(canAccessOrder({ ...base, cookieValue: tok, secret: "z".repeat(40) }), false, "токен, подписанный чужим секретом");
  assert.equal(canAccessOrder({ ...base, cookieValue: tok, secret: undefined }), false);
  // подмена: меняем срок или подпись
  const [id, exp, sig] = tok.split(".");
  assert.equal(verifyAccessToken(secret, `${id}.${Number(exp) + 99999}.${sig}`, id), false);
  assert.equal(verifyAccessToken(secret, `${id}.${exp}.${sig.slice(0, -2)}xx`, id), false);
  // срок жизни
  assert.equal(verifyAccessToken(secret, tok, id, Date.now() + 25 * 3600_000), false, "просроченный токен");
  assert.throws(() => issueAccessToken("short", id));
});

test("cookie с токенами: лимит, вытеснение старых, просроченные отбрасываются", () => {
  const secret = "k".repeat(40);
  let c: string | undefined;
  for (let i = 0; i < 12; i++) c = addTokenToCookie(c, issueAccessToken(secret, `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`));
  assert.equal(c!.split(",").length, 8);
  const old = issueAccessToken(secret, "33333333-3333-4333-8333-333333333333", Date.now() - 48 * 3600_000);
  assert.ok(!addTokenToCookie(old, issueAccessToken(secret, "44444444-4444-4444-8444-444444444444")).includes("3333"));
});

test("финансовые поля: админ и клиент напрямую их не меняют; через защищённую функцию — можно, с журналом", async () => {
  const orderId = await newOrder(1000);
  await db.exec(`reset role; set role authenticated; set test.role = 'authenticated'`);
  try {
  for (const col of ["total_amount = 1", "paid_amount = 5000", "pending_balance_amount = -900", "refunded_amount = 100", "delivery_fee = 50", "payment_method_choice = 'card'"]) {
    await assert.rejects(() => db.query(`update public.orders set ${col} where id = $1`, [orderId]), /Финансовые поля|Платёжные поля/, col);
  }
  // нефинансовые поля по-прежнему доступны (статус заказа)
  await db.query(`update public.orders set order_status = 'accepted' where id = $1`, [orderId]);
  // та же правка через security definer функцию (как admin_update_order_items) — разрешена
  await db.query(`select public.test_admin_edit($1, 1200)`, [orderId]);
  } finally {
    await db.exec(`reset role; set test.role = 'service_role'`);
  }
  assert.equal(Number((await orderRow(orderId)).total_amount), 1200);
  const audit = await db.query<{ operation: string; new_values: { total_amount: string } }>(`select operation, new_values from public.order_money_audit where order_id = $1`, [orderId]);
  assert.equal(audit.rows.length, 1, "каждое изменение суммы попало в журнал");
  assert.equal(Number(audit.rows[0].new_values.total_amount), 1200);
});

test("журналы только для добавления: записи платежей и финансов нельзя править и удалять", async () => {
  const d = deps();
  const orderId = await newOrder(300);
  await startPayment(d, { orderId, method: "sbp" });
  await assert.rejects(() => db.query(`update public.payment_events set event = 'x' where order_id = $1`, [orderId]), /только для добавления/);
  await assert.rejects(() => db.query(`delete from public.payment_events where order_id = $1`, [orderId]), /только для добавления/);
  await assert.rejects(() => db.query(`delete from public.order_money_audit`), /только для добавления/);
});

test("платёжные изменения заказа попадают в финансовый журнал с названием операции", async () => {
  const d = deps();
  const orderId = await newOrder(700);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  const a = await db.query<{ operation: string }>(`select operation from public.order_money_audit where order_id = $1 order by id`, [orderId]);
  assert.ok(a.rows.some((r) => r.operation === "payment_apply_status"));
});

test("оплата и изменение заказа: заказ увеличили до подтверждения → остаётся доплата; уменьшили → переплата в списке «требует внимания»", async () => {
  const d = deps();
  const up = await newOrder(1000);
  const a1 = (await startPayment(d, { orderId: up, method: "card" })).attempt;
  await db.query(`update public.orders set total_amount = 1300 where id = $1`, [up]); // правка состава админом
  d.mock.setState(a1.provider_order_id!, "paid");
  await syncAttempt(d, a1, "poll");
  let o = await orderRow(up);
  assert.equal(Number(o.paid_amount), 1000);
  assert.equal(Number(o.pending_balance_amount), 300);
  assert.equal((await publicState(d.store, up)).kind, "payable"); // клиенту предложена доплата

  const down = await newOrder(1000);
  const a2 = (await startPayment(d, { orderId: down, method: "card" })).attempt;
  await db.query(`update public.orders set total_amount = 800 where id = $1`, [down]);
  d.mock.setState(a2.provider_order_id!, "paid");
  await syncAttempt(d, a2, "poll");
  o = await orderRow(down);
  assert.equal(Number(o.pending_balance_amount), -200);
  const att = await d.store.attentionList();
  assert.ok(att.some((x) => x.order_id === down && x.reason === "overpaid"));
});

test("оплата и отмена: платёж пришёл после отмены → деньги учтены, Telegram нет, заказ в списке «требует внимания»", async () => {
  const d = deps();
  const orderId = await newOrder(500);
  const { attempt } = await startPayment(d, { orderId, method: "sbp" });
  await db.query(`update public.orders set order_status = 'cancelled' where id = $1`, [orderId]); // клиент отменил, пока платил
  d.mock.setState(attempt.provider_order_id!, "paid");
  const tg0 = await tgCount();
  const r = await syncAttempt(d, attempt, "callback");
  assert.equal(r?.outcome, "paid_after_cancel");
  assert.equal((await orderRow(orderId)).payment_status, "paid");
  assert.equal(await tgCount(), tg0, "кухню об отменённом заказе не уведомляем");
  assert.ok((await d.store.attentionList()).some((x) => x.order_id === orderId && x.reason === "paid_cancelled"));
  // повторное уведомление ничего не меняет
  assert.equal((await syncAttempt(d, attempt, "callback"))?.outcome, "duplicate_event");
});

test("параллельные возвраты: второй не начинается, пока результат первого не сверен", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  const results = await Promise.allSettled([
    refundOrder(d, { orderId, amountMinor: 60000, reason: "a", actorId: ADMIN }),
    refundOrder(d, { orderId, amountMinor: 60000, reason: "b", actorId: ADMIN }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(d.mock.refundCalls, 1);
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 600);
  // «в полёте» блокирует и индекс БД
  const t = await d.store.beginRefund(orderId, 10000, "c", ADMIN);
  await assert.rejects(() => d.store.beginRefund(orderId, 10000, "d", ADMIN), /ещё обрабатывается/);
  await d.store.finishRefund(t.refund_id, false, "тест");
});

test("потеря ответа банка после регистрации: повторно банк не регистрируем, платёж подхватывается сверкой по номеру попытки", async () => {
  const d = deps();
  const orderId = await newOrder(450);
  d.mock.loseNextRegisterResponse = true;
  await assert.rejects(() => startPayment(d, { orderId, method: "sbp" }), (e: PaymentError) => e.code === "provider_unavailable");
  assert.equal(d.mock.registerCalls, 1);
  const a = await d.store.getAttempt({ orderId });
  assert.equal(a?.status, "created");
  assert.equal(a?.provider_order_id, null);
  // клиент успел заплатить в банке (банк заказ создал); ответ нам потерялся
  const bankOrder = [...d.mock.orders.values()][0];
  d.mock.setState(bankOrder.id, "paid");
  await db.query(`update public.payment_attempts set created_at = now() - interval '10 minutes' where id = $1`, [a!.id]);
  await reconcile(d, 60);
  assert.equal((await orderRow(orderId)).payment_status, "paid");
  assert.equal(d.mock.registerCalls, 1, "повторной регистрации не было");
});

test("потеря ответа после регистрации: через 2 минуты попытка закрывается, но сверка всё равно находит оплату в банке", async () => {
  const d = deps();
  const orderId = await newOrder(450);
  d.mock.loseNextRegisterResponse = true;
  await assert.rejects(() => startPayment(d, { orderId, method: "card" }));
  const first = (await d.store.getAttempt({ orderId }))!;
  await db.query(`update public.payment_attempts set created_at = now() - interval '10 minutes' where id = $1`, [first.id]);
  const second = await startPayment(d, { orderId, method: "card" }); // новая попытка
  assert.equal(second.attempt.attempt_no, 2);
  assert.equal((await d.store.getAttempt({ attemptId: first.id }))?.status, "failed");
  d.mock.setState([...d.mock.orders.values()][0].id, "paid"); // старый банковский заказ всё же оплачен
  await db.query(`update public.payment_attempts set last_checked_at = null where id = $1`, [first.id]);
  await reconcile(d, 60);
  assert.equal((await orderRow(orderId)).payment_status, "paid");
  // вторая попытка оплачена дважды → дубль помечается, а не проводится повторно
  d.mock.setState(second.attempt.provider_order_id!, "paid");
  const r = await syncAttempt(d, second.attempt, "poll");
  assert.equal(r?.outcome, "duplicate_payment");
  assert.ok((await d.store.attentionList()).some((x) => x.order_id === orderId && x.reason === "duplicate"));
});

test("потеря ответа банка после возврата: деньги не возвращаются повторно, результат подтверждается сверкой", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  d.mock.loseNextRefundResponse = "after"; // банк вернул, ответ потерян
  await refundOrder(d, { orderId, amountMinor: 40000, reason: "потеря ответа", actorId: ADMIN });
  assert.equal(d.mock.refundCalls, 1, "после сверки повторного запроса на возврат не было");
  assert.equal(d.mock.orders.get(attempt.provider_order_id!)!.refunded, 40000);
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 400);
});

test("потеря запроса на возврат: сверка видит, что банк ничего не вернул, и повторяет с тем же ключом идемпотентности", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  d.mock.loseNextRefundResponse = "before";
  await refundOrder(d, { orderId, amountMinor: 25000, reason: "до банка не дошло", actorId: ADMIN });
  assert.equal(d.mock.refundCalls, 2);
  assert.equal(d.mock.orders.get(attempt.provider_order_id!)!.refunded, 25000, "возвращено ровно один раз");
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 250);
});

test("банк недоступен после сбоя возврата: возврат остаётся «в обработке», новый запрещён, сверка завершает его позже", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  d.mock.loseNextRefundResponse = "after";
  d.mock.statusDown = true;
  await assert.rejects(() => refundOrder(d, { orderId, amountMinor: 30000, reason: "x", actorId: ADMIN }), (e: PaymentError) => e.code === "refund_unknown");
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 0);
  await assert.rejects(() => refundOrder(d, { orderId, amountMinor: 30000, reason: "ещё раз", actorId: ADMIN }), /ещё обрабатывается/);
  assert.ok(d.mock.refundCalls === 1, "повторного запроса к банку не было");
  d.mock.statusDown = false;
  await db.query(`update public.payment_refunds set created_at = now() - interval '10 minutes' where status = 'requested' and order_id = $1`, [orderId]);
  await reconcile(d, 60);
  assert.equal(Number((await orderRow(orderId)).refunded_amount), 300);
  assert.equal(d.mock.refundCalls, 1, "сверка подтвердила результат, не повторяя возврат");
});

test("несовпадение сумм при сверке возврата: ничего не делаем и не угадываем", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  const t = await d.store.beginRefund(orderId, 50000, "x", ADMIN);
  d.mock.orders.get(attempt.provider_order_id!)!.refunded = 20000; // в банке уже частично возвращено что-то иное
  const res = await settleUnknownRefund(d, { refund_id: t.refund_id, external_refund_id: t.external_refund_id, amount_minor: 50000, provider_order_id: attempt.provider_order_id, order_id: orderId });
  assert.equal(res, "conflict");
  assert.equal(d.mock.refundCalls, 0);
});

test("запоздалое подтверждение: платёж подтверждён после истечения срока попытки", async () => {
  const d = deps();
  const orderId = await newOrder(500);
  const { attempt } = await startPayment(d, { orderId, method: "sbp" });
  const expired = { ...attempt, expires_at: new Date(Date.now() - 60_000).toISOString() };
  await syncAttempt(d, expired, "reconcile"); // банк ещё не оплачен → expired
  assert.equal((await d.store.getAttempt({ attemptId: attempt.id }))?.status, "expired");
  d.mock.setState(attempt.provider_order_id!, "paid"); // клиент всё же заплатил в приложении банка
  const r = await syncAttempt(d, expired, "callback");
  assert.equal(r?.outcome, "paid");
  assert.equal((await orderRow(orderId)).payment_status, "paid");
});

test("callback: идентификатор заказа банка подставляется из уведомления, если ответ на регистрацию потерялся", async () => {
  const d = deps();
  const orderId = await newOrder(450);
  d.mock.loseNextRegisterResponse = true;
  await assert.rejects(() => startPayment(d, { orderId, method: "sbp" }));
  const bank = [...d.mock.orders.values()][0];
  d.mock.setState(bank.id, "paid");
  const cb = await handleCallback(d, config.callbackToken, { mdOrder: bank.id, orderNumber: bank.number });
  assert.equal(cb.result, "paid");
  const a = await d.store.getAttempt({ orderId });
  assert.equal(a?.provider_order_id, bank.id);
  await refundOrder(d, { orderId, reason: "теперь возврат возможен", actorId: ADMIN });
});

test("фискализация на стороне банка: возврат и доплата через сайт блокируются, пока чек не реализован", async () => {
  const d = deps();
  const orderId = await newOrder(1000);
  const { attempt } = await startPayment(d, { orderId, method: "card" });
  d.mock.setState(attempt.provider_order_id!, "paid");
  await syncAttempt(d, attempt, "poll");
  const fiscalDeps = { ...d, config: { ...d.config, fiscal: { ffdVersion: "1.2" } } } as unknown as Deps;
  await assert.rejects(() => refundOrder(fiscalDeps, { orderId, reason: "x", actorId: ADMIN }), (e: PaymentError) => e.code === "fiscal_not_ready");
  await db.query(`update public.orders set total_amount = 1200, pending_balance_amount = 200 where id = $1`, [orderId]);
  await assert.rejects(() => startPayment(fiscalDeps, { orderId, method: "sbp" }), (e: PaymentError) => e.code === "fiscal_not_ready");
});

test("боевой режим: без выполненных условий готовности (фискализация, сертификат НУЦ, секреты) конфигурация не собирается", () => {
  const prod = {
    PAYMENT_CALLBACK_TOKEN: "t".repeat(30), PAYMENT_ACCESS_SECRET: "s".repeat(40), PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "production",
    PAYMENTS_ALLOW_LIVE: "yes", SBER_PROD_USERNAME: "u", SBER_PROD_PASSWORD: "p",
  };
  assert.throws(() => loadPaymentsConfig(prod), /Боевой режим не готов/);
  const issues = productionReadinessIssues(prod);
  assert.ok(issues.some((i) => i.includes("PAYMENT_FISCAL_MODE")));
  assert.ok(issues.some((i) => i.includes("PAYMENT_FISCAL_CONFIRMED")));
  assert.ok(issues.some((i) => i.includes("NODE_EXTRA_CA_CERTS")));
  assert.ok(issues.some((i) => i.includes("CRON_SECRET")));
  const ready = {
    ...prod, PAYMENT_FISCAL_MODE: "off", PAYMENT_FISCAL_CONFIRMED: "yes", PAYMENT_METHODS: "sbp,card", CRON_SECRET: "c".repeat(40),
    SUPABASE_SERVICE_ROLE_KEY: "x", NODE_EXTRA_CA_CERTS: "/etc/ssl/russian_trusted_root_ca.pem",
  };
  assert.deepEqual(productionReadinessIssues(ready), []);
  assert.equal(loadPaymentsConfig(ready).provider, "sberbank");
  // фискализация шлюза без параметров кассы не включается, значения не подставляются
  assert.throws(() => loadPaymentsConfig({ ...ready, PAYMENT_FISCAL_MODE: "sberbank" }), ConfigError);
});

test("секреты: токены обязаны быть длинными и различаться; тестовый контур не требует боевых условий", () => {
  const e = { PAYMENTS_PROVIDER: "sberbank", PAYMENTS_ENV: "test", SBER_TEST_USERNAME: "u", SBER_TEST_PASSWORD: "p" };
  assert.throws(() => loadPaymentsConfig({ ...e, PAYMENT_CALLBACK_TOKEN: "t".repeat(30) }), /PAYMENT_ACCESS_SECRET/);
  assert.throws(() => loadPaymentsConfig({ ...e, PAYMENT_CALLBACK_TOKEN: "t".repeat(30), PAYMENT_ACCESS_SECRET: "short" }), ConfigError);
  const same = "q".repeat(40);
  assert.throws(() => loadPaymentsConfig({ ...e, PAYMENT_CALLBACK_TOKEN: same, PAYMENT_ACCESS_SECRET: same }), ConfigError);
  assert.throws(() => loadPaymentsConfig({ ...e, PAYMENT_CALLBACK_TOKEN: same, PAYMENT_ACCESS_SECRET: "s".repeat(40), CRON_SECRET: same }), ConfigError);
  assert.equal(loadPaymentsConfig({ ...e, PAYMENT_CALLBACK_TOKEN: "t".repeat(30), PAYMENT_ACCESS_SECRET: "s".repeat(40) }).provider, "sberbank");
});
