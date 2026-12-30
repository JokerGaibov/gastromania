// Приведение ответа getOrderStatusExtended.do к общему виду.
// Значения orderStatus по документации шлюза:
//   0 зарегистрирован, не оплачен; 1 холд (двухстадийный); 2 полная авторизация/оплачен;
//   3 авторизация отменена; 4 возврат; 5 ACS-аутентификация (3-D Secure); 6 отклонён.
// paymentAmountInfo.paymentState: CREATED | APPROVED | DEPOSITED | REVERSED | REFUNDED | DECLINED.
// Сайт использует одностадийный платёж, поэтому «оплачено» = orderStatus 2.
// Холд (1) как оплату НЕ принимаем: деньги ещё не списаны.

import type { NormalizedStatus } from "../types.ts";

export function mapSberStatus(data: Record<string, unknown>, nowMs = Date.now()): NormalizedStatus {
  const orderStatus = data.orderStatus === undefined ? undefined : Number(data.orderStatus);
  const info = (data.paymentAmountInfo ?? {}) as Record<string, unknown>;
  const paymentState = typeof info.paymentState === "string" ? info.paymentState : undefined;
  const refunded = Number(info.refundedAmount ?? 0) || 0;

  let state: NormalizedStatus["state"] = "unknown";
  if (orderStatus === 2 || paymentState === "DEPOSITED") state = "paid";
  if (orderStatus === 4 || paymentState === "REFUNDED") state = refunded > 0 ? "refunded" : "refunded";
  else if (orderStatus === 3 || paymentState === "REVERSED") state = "reversed";
  else if (orderStatus === 6 || paymentState === "DECLINED") state = "declined";
  else if (orderStatus === 5 || orderStatus === 1 || paymentState === "APPROVED") state = "pending";
  else if (orderStatus === 0 || paymentState === "CREATED") state = "created";

  // Частичный возврат оплаченного заказа: заказ остаётся оплаченным (orderStatus 2),
  // но refundedAmount > 0 — сообщаем об этом отдельным полем.
  const amount = data.amount === undefined ? undefined : Number(data.amount);
  // Просроченный заказ шлюз отдаёт как отклонённый/незавершённый — различаем по таймеру.
  const expirationMs = typeof data.expiration === "string" ? Date.parse(data.expiration) : NaN;
  if ((state === "created") && Number.isFinite(expirationMs) && expirationMs < nowMs) state = "expired";

  return {
    state,
    amountMinor: Number.isFinite(amount) ? amount : undefined,
    currency: data.currency === undefined ? undefined : String(data.currency),
    providerOrderNumber: typeof data.orderNumber === "string" ? data.orderNumber : undefined,
    refundedMinor: refunded,
    // В журнал — только безопасные поля; cardAuthInfo (даже маска) не сохраняем.
    raw: {
      orderStatus,
      paymentState,
      actionCode: data.actionCode,
      actionCodeDescription: data.actionCodeDescription,
      errorCode: data.errorCode,
    },
  };
}
