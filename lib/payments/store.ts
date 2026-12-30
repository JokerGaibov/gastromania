// Хранилище платежей: тонкая обёртка над SQL-функциями из миграции
// 20261230100000_sberbank_payments.sql. Вся бизнес-защита (блокировки, сверка
// суммы, идемпотентность) живёт в БД; этот слой только вызывает функции.
// `rpc` внедряется: в приложении это service_role-клиент Supabase, в автотестах —
// реальная БД (PGlite) с применённой миграцией.

import type { ApplyResult, Attempt, OrderForPayment, PaymentMethod, ProviderName } from "./types.ts";

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export type RefundTicket = {
  refund_id: string;
  external_refund_id: string;
  amount_minor: number;
  attempt_id: string;
  provider: ProviderName;
  provider_order_id: string | null;
  provider_order_number: string;
};

export class PaymentStore {
  private rpc: Rpc;
  constructor(rpc: Rpc) {
    this.rpc = rpc;
  }

  getOrder(orderId: string) {
    return this.rpc("payment_get_order", { p_order_id: orderId }) as Promise<OrderForPayment | null>;
  }

  getAttempt(ref: { attemptId?: string; providerOrderId?: string; providerOrderNumber?: string; orderId?: string }) {
    return this.rpc("payment_get_attempt", {
      p_attempt_id: ref.attemptId ?? null,
      p_provider_order_id: ref.providerOrderId ?? null,
      p_provider_order_number: ref.providerOrderNumber ?? null,
      p_order_id: ref.orderId ?? null,
    }) as Promise<Attempt | null>;
  }

  beginAttempt(orderId: string, method: PaymentMethod, provider: ProviderName, sessionSecs: number) {
    return this.rpc("payment_begin_attempt", {
      p_order_id: orderId,
      p_method: method,
      p_provider: provider,
      p_session_secs: sessionSecs,
    }) as Promise<{ attempt: Attempt; reused: boolean }>;
  }

  attachProvider(attemptId: string, providerOrderId: string, formUrl: string, payload?: Record<string, unknown>) {
    return this.rpc("payment_attach_provider", {
      p_attempt_id: attemptId,
      p_provider_order_id: providerOrderId,
      p_form_url: formUrl,
      p_payload: payload ?? null,
    }) as Promise<Attempt>;
  }

  registerFailed(attemptId: string, code: string, message: string) {
    return this.rpc("payment_register_failed", { p_attempt_id: attemptId, p_code: code, p_message: message }) as Promise<Attempt>;
  }

  applyStatus(attemptId: string, status: Record<string, unknown>, source: string, dedupeKey: string | null) {
    return this.rpc("payment_apply_status", {
      p_attempt_id: attemptId,
      p_status: status,
      p_source: source,
      p_dedupe_key: dedupeKey,
    }) as Promise<ApplyResult>;
  }

  staleAttempts(minAgeSecs: number, limit = 50) {
    return this.rpc("payment_stale_attempts", { p_min_age_secs: minAgeSecs, p_limit: limit }) as Promise<Attempt[]>;
  }

  beginRefund(orderId: string, amountMinor: number, reason: string, actorId: string) {
    return this.rpc("payment_begin_refund", {
      p_order_id: orderId,
      p_amount_minor: amountMinor,
      p_reason: reason,
      p_actor: actorId,
    }) as Promise<RefundTicket>;
  }

  finishRefund(refundId: string, ok: boolean, error?: string, payload?: Record<string, unknown>) {
    return this.rpc("payment_finish_refund", {
      p_refund_id: refundId,
      p_ok: ok,
      p_error: error ?? null,
      p_payload: payload ?? null,
    }) as Promise<{ status: string; applied: boolean }>;
  }

  pendingRefunds(minAgeSecs = 120) {
    return this.rpc("payment_pending_refunds", { p_min_age_secs: minAgeSecs }) as Promise<
      { refund_id: string; external_refund_id: string; amount_minor: number; provider: ProviderName; provider_order_id: string | null; order_id: string }[]
    >;
  }

  attentionList() {
    return this.rpc("payment_attention_list", {}) as Promise<{ order_id: string; order_number: number; reason: string; text: string; at: string | null }[]>;
  }

  orderSummary(orderId: string) {
    return this.rpc("payment_order_summary", { p_order_id: orderId }) as Promise<{
      attempts: Attempt[];
      refunds: { id: string; amount_minor: number; status: string; reason: string; created_at: string; error_message: string | null }[];
    }>;
  }
}
