// Провайдер Сбербанка: регистрация платежа, статус, возврат.

import type { PaymentsConfig } from "../config.ts";
import { ProviderError, type NormalizedStatus, type PaymentMethod, type PaymentProvider, type RefundInput, type RegisterInput, type RegisterResult, type StatusRef } from "../types.ts";
import { SberbankClient, type FetchLike } from "./client.ts";
import { buildOrderBundle } from "./fiscal.ts";
import { mapSberStatus } from "./mapping.ts";

type SberCfg = Extract<PaymentsConfig, { provider: "sberbank" }>;

/** Параметры способа оплаты (jsonParams register.do). */
export function methodParams(method: PaymentMethod): { jsonParams?: Record<string, string> } {
  // СБП — динамический QR по сценарию C2B (документация «СБП/ЦР»); у банка должен
  // быть подключён договор по СБП. Карта и SberPay открываются на платёжной
  // странице банка (formUrl): SberPay показывается там при подключении у мерчанта.
  if (method === "sbp") return { jsonParams: { qrType: "DYNAMIC_QR_SBP", "sbp.scenario": "C2B" } };
  return {};
}

export class SberbankProvider implements PaymentProvider {
  readonly name = "sberbank" as const;
  private client: SberbankClient;
  private cfg: SberCfg;

  constructor(cfg: SberCfg, fetchImpl?: FetchLike) {
    this.cfg = cfg;
    this.client = new SberbankClient({ baseUrl: cfg.baseUrl, userName: cfg.userName, password: cfg.password, fetchImpl });
  }

  async register(input: RegisterInput): Promise<RegisterResult> {
    const bundle =
      this.cfg.fiscal && input.lines?.length ? buildOrderBundle(this.cfg.fiscal, input.lines, input.amountMinor) : undefined;
    const params: Record<string, unknown> = {
      orderNumber: input.orderNumber,
      amount: input.amountMinor,
      currency: "643",
      returnUrl: input.returnUrl,
      failUrl: input.failUrl,
      dynamicCallbackUrl: input.callbackUrl,
      description: input.description.slice(0, 598),
      language: "ru",
      sessionTimeoutSecs: input.sessionTimeoutSecs,
      email: input.email,
      phone: input.phone && /^(\+?)\d{7,15}$/.test(input.phone) ? input.phone : undefined,
      orderBundle: bundle,
      ...methodParams(input.method),
    };
    const data = await this.client.call("register.do", params);
    const orderId = typeof data.orderId === "string" ? data.orderId : "";
    const formUrl = typeof data.formUrl === "string" ? data.formUrl : "";
    if (!orderId || !formUrl) throw new ProviderError("Банк не вернул ссылку на оплату", "bad_response", true);
    return { providerOrderId: orderId, formUrl, externalParams: data.externalParams as Record<string, unknown> | undefined };
  }

  async getStatus(ref: StatusRef): Promise<NormalizedStatus> {
    if (!ref.providerOrderId && !ref.orderNumber) throw new ProviderError("Не указан заказ для проверки", "bad_request");
    const data = await this.client.call("getOrderStatusExtended.do", {
      orderId: ref.providerOrderId,
      orderNumber: ref.providerOrderId ? undefined : ref.orderNumber,
    });
    return mapSberStatus(data);
  }

  async refund(input: RefundInput) {
    const bundle = undefined; // чек возврата передаётся только при включённой фискализации — см. docs/payments.md
    const method = input.mode === "reverse" ? "reverse.do" : "refund.do";
    const data = await this.client.call(method, {
      orderId: input.providerOrderId,
      amount: input.amountMinor,
      // externalRefundId — ключ идемпотентности возврата: повтор с теми же данными
      // шлюз обрабатывает как повтор, а не как новый возврат.
      jsonParams: input.mode === "refund" ? { externalRefundId: input.externalRefundId } : undefined,
      orderBundle: bundle,
    });
    return { ok: true as const, raw: { errorCode: data.errorCode } };
  }
}
