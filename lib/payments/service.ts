// Оркестрация платежей. Не зависит от Next.js: принимает провайдера, хранилище и
// конфигурацию. Главные правила:
//  • сумма платежа берётся из БД (orders.total_amount), клиент её не передаёт;
//  • «оплачено» устанавливается ТОЛЬКО после серверного запроса статуса у банка
//    (getOrderStatusExtended) — тело уведомления (callback) доказательством не служит;
//  • любой повтор (уведомления, опросы, двойной клик) безопасен: итог определяет БД.

import { timingSafeEqual } from "node:crypto";
import { fiscalBlocksOperation, type PaymentsConfig } from "./config.ts";
import { rubToMinor } from "./money.ts";
import type { PaymentStore } from "./store.ts";
import {
  ProviderError,
  type ApplyResult,
  type Attempt,
  type FiscalLine,
  type NormalizedStatus,
  type OrderForPayment,
  type PaymentMethod,
  type PaymentProvider,
  type PublicPaymentState,
} from "./types.ts";

export type Deps = {
  store: PaymentStore;
  provider: PaymentProvider;
  config: Exclude<PaymentsConfig, { provider: "off" }>;
  now?: () => number;
};

export class PaymentError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "PaymentError";
    this.code = code;
  }
}

/** Сравнение секретов за постоянное время. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function callbackUrl(config: Deps["config"]): string {
  return `${config.siteOrigin}/api/payments/callback?token=${encodeURIComponent(config.callbackToken)}`;
}

function linesFor(order: OrderForPayment, attempt: Attempt): FiscalLine[] | undefined {
  if (attempt.kind !== "full") return undefined; // для доплаты состав чека определяет заказчик — см. docs/payments.md
  const lines: FiscalLine[] = order.items.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unitPriceMinor: rubToMinor(i.unit_price),
    amountMinor: rubToMinor(i.subtotal),
    kind: "item",
  }));
  const fee = rubToMinor(order.delivery_fee);
  if (fee > 0) lines.push({ name: "Доставка", quantity: 1, unitPriceMinor: fee, amountMinor: fee, kind: "delivery" });
  return lines;
}

/** Нажатие «Оплатить»: создаёт (или находит живую) попытку и регистрирует её в банке. */
export async function startPayment(deps: Deps, input: { orderId: string; method: PaymentMethod }) {
  const { store, provider, config } = deps;
  if (!config.methods.includes(input.method)) throw new PaymentError("Этот способ оплаты недоступен", "method_disabled");

  let begin: Awaited<ReturnType<PaymentStore["beginAttempt"]>>;
  try {
    begin = await store.beginAttempt(input.orderId, input.method, provider.name, config.sessionTimeoutSecs);
  } catch (e) {
    throw new PaymentError(e instanceof Error ? e.message : "Не удалось начать оплату", "begin_failed");
  }
  let attempt = begin.attempt;
  if (attempt.kind === "surcharge") {
    const blocked = fiscalBlocksOperation("fiscal" in config ? config : {}, "surcharge");
    if (blocked) throw new PaymentError(blocked, "fiscal_not_ready");
  }

  // Двойное нажатие / вторая вкладка: возвращаем уже зарегистрированную ссылку.
  if (attempt.status === "registered" && attempt.form_url) return { attempt, formUrl: attempt.form_url, reused: true };
  if (attempt.status === "created" && begin.reused) {
    // Параллельный запрос (двойное нажатие, вторая вкладка) уже регистрирует
    // этот платёж у банка: ждём его результата, но сами НЕ регистрируем повторно.
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const cur = await store.getAttempt({ attemptId: attempt.id });
      if (cur?.status === "registered" && cur.form_url) return { attempt: cur, formUrl: cur.form_url, reused: true };
      if (cur && cur.status !== "created") throw new PaymentError("Платёж не удалось оформить. Попробуйте ещё раз", "not_payable");
    }
    throw new PaymentError("Платёж ещё оформляется. Подождите немного и повторите", "in_progress");
  }
  if (attempt.status !== "created") throw new PaymentError("Платёж уже обработан", "not_payable");

  const order = await store.getOrder(input.orderId);
  if (!order) throw new PaymentError("Заказ не найден", "no_order");

  const origin = config.siteOrigin;
  const back = `${origin}/checkout/payment/${order.id}`;
  try {
    const reg = await provider.register({
      orderNumber: attempt.provider_order_number,
      amountMinor: attempt.amount_minor,
      method: attempt.method,
      returnUrl: `${back}?result=return`,
      failUrl: `${back}?result=fail`,
      callbackUrl: callbackUrl(config),
      description: `Заказ №${order.order_number} — Gastromania`,
      email: order.guest_email ?? undefined,
      phone: order.guest_phone ?? undefined,
      sessionTimeoutSecs: config.sessionTimeoutSecs,
      lines: linesFor(order, attempt),
    });
    attempt = await store.attachProvider(attempt.id, reg.providerOrderId, reg.formUrl);
    return { attempt, formUrl: reg.formUrl, reused: false };
  } catch (e) {
    if (e instanceof ProviderError) {
      // Сетевой сбой: исход регистрации неизвестен — попытку не закрываем, её
      // подберёт сверка (банк мог создать заказ). Для ошибок данных — закрываем.
      if (!e.retryable) await store.registerFailed(attempt.id, e.code, e.message);
      throw new PaymentError(
        e.retryable ? "Платёжный сервис временно недоступен. Попробуйте ещё раз через минуту" : "Банк не принял платёж. Попробуйте другой способ оплаты",
        e.retryable ? "provider_unavailable" : "provider_rejected",
      );
    }
    throw e;
  }
}

function toApplyPayload(status: NormalizedStatus) {
  return {
    state: status.state,
    amount_minor: status.amountMinor ?? null,
    currency: status.currency ?? null,
    provider_order_number: status.providerOrderNumber ?? null,
    refunded_minor: status.refundedMinor ?? 0,
    ...(status.raw ?? {}),
  };
}

/** Серверная проверка статуса у банка и применение результата. Единственный путь к «оплачено». */
export async function syncAttempt(
  deps: Deps,
  attempt: Attempt,
  source: "callback" | "poll" | "return" | "reconcile",
): Promise<ApplyResult | null> {
  // Если идентификатор заказа в банке неизвестен (потеряли ответ на регистрацию),
  // спрашиваем банк по нашему уникальному номеру попытки — повторно НЕ регистрируем.
  let status: NormalizedStatus;
  if (attempt.provider_order_id) {
    status = await deps.provider.getStatus({ providerOrderId: attempt.provider_order_id });
  } else {
    try {
      status = await deps.provider.getStatus({ orderNumber: attempt.provider_order_number });
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      // Банк недоступен — ничего не решаем. Банк не знает такого заказа и время вышло — закрываем.
      if (!e.retryable && (deps.now?.() ?? Date.now()) > Date.parse(attempt.expires_at) && attempt.status === "created") {
        return deps.store.applyStatus(attempt.id, { state: "expired" }, source, "expired-unregistered");
      }
      if (e.retryable) throw e;
      return null;
    }
  }
  let state = status.state;
  // Незавершённый платёж с вышедшим сроком — просрочен.
  if ((state === "created" || state === "pending") && (deps.now?.() ?? Date.now()) > Date.parse(attempt.expires_at)) {
    state = "expired";
  }
  const payload = toApplyPayload({ ...status, state });
  // Ключ дедупликации: одно и то же итоговое состояние применяется один раз.
  const key = `${state}:${status.amountMinor ?? ""}:${status.refundedMinor ?? 0}`;
  return deps.store.applyStatus(attempt.id, payload, source, state === "created" || state === "pending" ? null : key);
}

export type CallbackBody = { mdOrder?: unknown; orderNumber?: unknown; operation?: unknown; status?: unknown };

/**
 * Уведомление банка. В документации шлюза у уведомления нет подписи, поэтому:
 *  1) проверяем секретный токен из URL (задаётся в настройках мерчанта/dynamicCallbackUrl);
 *  2) НЕ верим телу — по mdOrder делаем запрос статуса у банка и применяем его результат.
 * Для неизвестных заказов отвечаем «ок» без подробностей (не раскрываем, что есть в системе).
 */
export async function handleCallback(deps: Deps, token: string | null, body: CallbackBody) {
  if (!token || !safeEqual(token, deps.config.callbackToken)) return { http: 403 as const, result: "forbidden" };
  const mdOrder = typeof body.mdOrder === "string" ? body.mdOrder : "";
  const orderNumber = typeof body.orderNumber === "string" ? body.orderNumber : "";
  if (!mdOrder && !orderNumber) return { http: 400 as const, result: "bad_request" };

  let attempt = mdOrder ? await deps.store.getAttempt({ providerOrderId: mdOrder }) : null;
  // Ответ на регистрацию мог потеряться — тогда банк известен нам только по номеру попытки.
  if (!attempt && orderNumber) attempt = await deps.store.getAttempt({ providerOrderNumber: orderNumber });
  if (!attempt) return { http: 200 as const, result: "ignored" };
  try {
    // Ответ на регистрацию мог потеряться: идентификатор заказа в банке берём из уведомления
    // (он нужен для возвратов). Подлинность проверит запрос статуса ниже.
    if (!attempt.provider_order_id && mdOrder) {
      attempt = await deps.store.attachProvider(attempt.id, mdOrder, attempt.form_url ?? "");
    }
    const res = await syncAttempt(deps, attempt, "callback");
    return { http: 200 as const, result: res?.outcome ?? "pending" };
  } catch (e) {
    // Банк повторит уведомление (3 попытки через 60 с), а сверка подберёт остальное.
    if (e instanceof ProviderError) return { http: 503 as const, result: "retry" };
    throw e;
  }
}

/** Возврат клиента на сайт: показываем состояние после проверки у банка. */
export async function refreshOrderPayment(deps: Deps, orderId: string) {
  const attempt = await deps.store.getAttempt({ orderId });
  if (attempt && (attempt.status === "created" || attempt.status === "registered" || attempt.status === "superseded")) {
    try {
      await syncAttempt(deps, attempt, "return");
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e; // банк недоступен — покажем «ожидаем подтверждения»
    }
  }
}

/** Сверка зависших платежей и недоделанных возвратов (по cron/вручную). */
export async function reconcile(deps: Deps, minAgeSecs = 120) {
  const out = { checked: 0, changed: 0, errors: 0, refundsRetried: 0 };
  for (const a of await deps.store.staleAttempts(minAgeSecs)) {
    out.checked++;
    try {
      const r = await syncAttempt(deps, a, "reconcile");
      if (r && r.outcome !== "noop" && r.outcome !== "duplicate_event") out.changed++;
    } catch {
      out.errors++;
    }
  }
  for (const r of await deps.store.pendingRefunds(minAgeSecs)) {
    if (!r.provider_order_id) continue;
    try {
      const res = await settleUnknownRefund(deps, r);
      if (res === "done") out.refundsRetried++;
      if (res === "conflict") out.errors++;
    } catch {
      out.errors++;
    }
  }
  return out;
}

type PendingRefund = { refund_id: string; external_refund_id: string; amount_minor: number; provider_order_id: string | null; order_id: string };

/**
 * Возврат с неизвестным исходом (процесс упал или банк не ответил). Деньги вслепую
 * не возвращаем: СНАЧАЛА спрашиваем банк, сколько уже возвращено.
 *  • банк уже вернул эту сумму → фиксируем результат, запроса на возврат не шлём;
 *  • банк ничего не вернул → повторяем запрос с ТЕМ ЖЕ ключом externalRefundId
 *    (повтор с теми же данными шлюз обрабатывает как повтор, а не как новый возврат);
 *  • суммы не сходятся → ничего не делаем, возврат остаётся «в обработке» для человека.
 */
export async function settleUnknownRefund(deps: Deps, r: PendingRefund): Promise<"done" | "failed" | "conflict"> {
  if (!r.provider_order_id) return "conflict";
  const order = await deps.store.getOrder(r.order_id);
  if (!order) return "conflict";
  const status = await deps.provider.getStatus({ providerOrderId: r.provider_order_id });
  const dbRefunded = rubToMinor(order.refunded_amount);
  const bankRefunded = status.refundedMinor ?? 0;

  const alreadyDone = status.state === "reversed" || bankRefunded >= dbRefunded + r.amount_minor;
  if (alreadyDone) {
    await deps.store.finishRefund(r.refund_id, true);
    return "done";
  }
  if (bankRefunded > dbRefunded) return "conflict"; // частично вернули — не угадываем
  try {
    await deps.provider.refund({ providerOrderId: r.provider_order_id, amountMinor: r.amount_minor, mode: "refund", externalRefundId: r.external_refund_id });
  } catch (e) {
    if (e instanceof ProviderError && !e.retryable) {
      await deps.store.finishRefund(r.refund_id, false, e.message);
      return "failed";
    }
    throw e;
  }
  await deps.store.finishRefund(r.refund_id, true);
  return "done";
}

/** Возврат (полный или частичный). Роль администратора проверяет вызывающий код И функция БД. */
export async function refundOrder(deps: Deps, input: { orderId: string; amountMinor?: number; reason: string; actorId: string }) {
  const blocked = fiscalBlocksOperation("fiscal" in deps.config ? deps.config : {}, "refund");
  if (blocked) throw new PaymentError(blocked, "fiscal_not_ready");

  const order = await deps.store.getOrder(input.orderId);
  if (!order) throw new PaymentError("Заказ не найден", "no_order");
  const paidMinor = rubToMinor(order.paid_amount ?? order.total_amount);
  const amount = input.amountMinor ?? paidMinor - rubToMinor(order.refunded_amount);

  // Запись о возврате создаётся ДО обращения к банку, под блокировкой заказа и только если
  // нет другого незавершённого возврата. Сбой после этой точки не теряет следов операции.
  const ticket = await deps.store.beginRefund(input.orderId, amount, input.reason, input.actorId).catch((e) => {
    throw new PaymentError(e instanceof Error ? e.message : "Возврат невозможен", "refund_rejected");
  });
  if (!ticket.provider_order_id) {
    await deps.store.finishRefund(ticket.refund_id, false, "Нет идентификатора заказа в банке — вернуть через кабинет банка");
    throw new PaymentError("У платежа нет идентификатора в банке — возврат оформите в кабинете банка", "refund_rejected");
  }

  // Возврат в день оплаты (до расчётов) — отмена, позже — возврат. Окно банка (~23:59 МСК)
  // мы не предполагаем: режим reverse — только для полной суммы в тот же день по МСК.
  const paidAt = order.paid_at ? Date.parse(order.paid_at) : 0;
  const now = deps.now?.() ?? Date.now();
  const sameDay = paidAt > 0 && new Date(paidAt + 3 * 3600_000).toISOString().slice(0, 10) === new Date(now + 3 * 3600_000).toISOString().slice(0, 10);
  const mode = sameDay && amount === paidMinor && deps.provider.name === "sberbank" ? "reverse" : "refund";

  try {
    await deps.provider.refund({ providerOrderId: ticket.provider_order_id, amountMinor: amount, mode, externalRefundId: ticket.external_refund_id });
  } catch (e) {
    if (e instanceof ProviderError && !e.retryable) {
      await deps.store.finishRefund(ticket.refund_id, false, e.message);
      throw new PaymentError(`Банк отклонил возврат: ${e.message}`, "refund_rejected");
    }
    // Ответ потерян: исход неизвестен. Повторять вслепую нельзя — сверяемся с банком.
    try {
      const res = await settleUnknownRefund(deps, { ...ticket, order_id: input.orderId });
      if (res === "done") return { refundId: ticket.refund_id, amountMinor: amount };
    } catch {
      /* банк недоступен — вернём «неизвестно», остальное сделает сверка */
    }
    throw new PaymentError("Исход возврата пока неизвестен. Повторно возврат не оформляйте — он сверится с банком автоматически", "refund_unknown");
  }
  await deps.store.finishRefund(ticket.refund_id, true);
  return { refundId: ticket.refund_id, amountMinor: amount };
}

/** Что показать клиенту на странице оплаты. */
export async function publicState(store: PaymentStore, orderId: string): Promise<PublicPaymentState> {
  const order = await store.getOrder(orderId);
  if (!order) return { kind: "unavailable", reason: "Заказ не найден" };
  if (order.order_status === "cancelled") return { kind: "cancelled" };
  const attempt = await store.getAttempt({ orderId });
  if (order.payment_status === "refunded") return { kind: "refunded" };
  if (order.payment_status === "paid") {
    if (order.pending_balance_amount > 0 && order.refunded_amount === 0) {
      return { kind: "payable", amountMinor: rubToMinor(order.pending_balance_amount), surcharge: true };
    }
    return { kind: "paid", amountMinor: rubToMinor(order.paid_amount ?? order.total_amount) };
  }
  if (attempt?.status === "registered" && Date.parse(attempt.expires_at) > Date.now()) {
    return { kind: "pending", method: attempt.method, formUrl: attempt.form_url };
  }
  if (attempt?.status === "needs_review") return { kind: "review" };
  if (attempt?.status === "expired") return { kind: "expired" };
  if (attempt?.status === "cancelled") return { kind: "cancelled" };
  if (order.payment_status === "failed" || attempt?.status === "failed") return { kind: "failed" };
  return { kind: "payable", amountMinor: rubToMinor(order.total_amount), surcharge: false };
}
