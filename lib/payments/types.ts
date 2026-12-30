// Общие типы платёжного модуля. Модуль не зависит от Next.js и Supabase-клиента:
// его можно перенести вместе с проектом на любой хостинг (Yandex Cloud) —
// меняется только реализация PaymentStore (см. store.ts) и переменные окружения.

export type PaymentMethod = "sbp" | "sberpay" | "card";

/** Порядок способов оплаты в интерфейсе: СБП, SberPay, банковская карта. */
export const PAYMENT_METHOD_ORDER: readonly PaymentMethod[] = ["sbp", "sberpay", "card"];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  sbp: "СБП",
  sberpay: "SberPay",
  card: "Банковская карта",
};

export type ProviderName = "sberbank" | "mock";

/** Состояние платежа, приведённое к общему виду (не зависит от банка). */
export type NormalizedState =
  | "created" // зарегистрирован, клиент ещё не платил
  | "pending" // идёт оплата (3-D Secure, подтверждение в приложении)
  | "paid" // деньги авторизованы/списаны
  | "declined" // банк отклонил
  | "reversed" // оплата отменена
  | "expired" // время на оплату вышло
  | "refunded" // выполнен возврат
  | "unknown";

export type NormalizedStatus = {
  state: NormalizedState;
  amountMinor?: number;
  currency?: string;
  providerOrderNumber?: string;
  refundedMinor?: number;
  /** Очищенные поля ответа банка для журнала. Номера карты здесь не бывает. */
  raw?: Record<string, unknown>;
};

export type FiscalLine = { name: string; quantity: number; unitPriceMinor: number; amountMinor: number; kind: "item" | "delivery" };

export type RegisterInput = {
  /** Наш уникальный номер попытки (orderNumber у банка). */
  orderNumber: string;
  amountMinor: number;
  method: PaymentMethod;
  returnUrl: string;
  failUrl: string;
  callbackUrl: string;
  description: string;
  email?: string;
  phone?: string;
  sessionTimeoutSecs: number;
  /** Состав заказа — только для передачи кассе, если включена фискализация. */
  lines?: FiscalLine[];
};

export type RegisterResult = {
  providerOrderId: string;
  formUrl: string;
  /** Нужны ли параметры из ответа (ссылка СБП, диплинк SberPay) — для будущего UI. */
  externalParams?: Record<string, unknown>;
};

export type StatusRef = { providerOrderId?: string; orderNumber?: string };

export type RefundInput = {
  providerOrderId: string;
  amountMinor: number;
  /**
   * reverse — отмена в день оплаты (до расчётов между банками, ~до 23:59 МСК),
   * refund — возврат после расчётов. Выбор делает сервис по дате оплаты.
   */
  mode: "refund" | "reverse";
  /** Ключ идемпотентности возврата (externalRefundId у банка). */
  externalRefundId: string;
  lines?: FiscalLine[];
};

export interface PaymentProvider {
  readonly name: ProviderName;
  register(input: RegisterInput): Promise<RegisterResult>;
  getStatus(ref: StatusRef): Promise<NormalizedStatus>;
  refund(input: RefundInput): Promise<{ ok: true; raw?: Record<string, unknown> }>;
}

/**
 * Ошибка провайдера. `retryable` — стоит ли повторить позже (сбой сети,
 * «временная недоступность»); для ошибок данных (неверный параметр) — false.
 */
export class ProviderError extends Error {
  code: string;
  retryable: boolean;
  constructor(message: string, code = "provider_error", retryable = false) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.retryable = retryable;
  }
}

export type AttemptStatus =
  | "created"
  | "registered"
  | "paid"
  | "paid_duplicate"
  | "failed"
  | "expired"
  | "cancelled"
  | "superseded"
  | "needs_review";

export type Attempt = {
  id: string;
  order_id: string;
  provider: ProviderName;
  kind: "full" | "surcharge";
  method: PaymentMethod;
  provider_order_number: string;
  provider_order_id: string | null;
  amount_minor: number;
  currency: string;
  status: AttemptStatus;
  form_url: string | null;
  attempt_no: number;
  expires_at: string;
  last_checked_at: string | null;
  error_code: string | null;
  error_message: string | null;
};

export type OrderForPayment = {
  id: string;
  order_number: number;
  total_amount: number;
  delivery_fee: number;
  paid_amount: number | null;
  paid_at: string | null;
  refunded_amount: number;
  pending_balance_amount: number;
  order_status: string;
  payment_status: "pending" | "paid" | "failed" | "refunded" | "cancelled";
  guest_email: string | null;
  guest_phone: string | null;
  items: { name: string; unit_price: number; quantity: number; subtotal: number }[];
};

export type ApplyOutcome =
  | "paid"
  | "surcharge_paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "reversed_after_paid"
  | "external_refund"
  | "duplicate_payment"
  | "duplicate_event"
  | "mismatch"
  | "noop";

export type ApplyResult = {
  outcome: ApplyOutcome;
  attempt_status: AttemptStatus;
  order_payment_status: string;
  paid_now: boolean;
};

/** Что видит клиент на странице оплаты. */
export type PublicPaymentState =
  | { kind: "payable"; amountMinor: number; surcharge: boolean }
  | { kind: "pending"; method: PaymentMethod; formUrl: string | null }
  | { kind: "paid"; amountMinor: number }
  | { kind: "failed" }
  | { kind: "cancelled" }
  | { kind: "expired" }
  | { kind: "review" }
  | { kind: "refunded" }
  | { kind: "unavailable"; reason: string };
