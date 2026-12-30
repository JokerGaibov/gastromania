// MOCK-ПРОВАЙДЕР. Это НЕ Сбербанк: он имитирует шлюз в памяти для локальной
// разработки и автотестов. Результаты его работы не являются тестами банка и
// не подтверждают совместимость с реальным шлюзом. В production запрещён (config.ts).

import { randomUUID } from "node:crypto";
import { ProviderError, type NormalizedStatus, type PaymentProvider, type RefundInput, type RegisterInput, type RegisterResult, type StatusRef } from "../types.ts";

type MockOrder = {
  id: string;
  number: string;
  amount: number;
  state: NormalizedStatus["state"];
  refunded: number;
  refundKeys: Map<string, number>;
};

export class MockProvider implements PaymentProvider {
  readonly name = "mock" as const;
  orders = new Map<string, MockOrder>();
  registerCalls = 0;
  refundCalls = 0;
  failNextRegister = false;
  /** Банк создал заказ, но ответ потерян (сетевой сбой после регистрации). */
  loseNextRegisterResponse = false;
  /** Потеря ответа на возврат: 'after' — банк вернул деньги, ответ потерян; 'before' — запрос до банка не дошёл. */
  loseNextRefundResponse: "after" | "before" | null = null;
  /** Банк недоступен для проверки статуса. */
  statusDown = false;
  /** Подмена суммы в ответе статуса (для теста защиты). */
  overrideAmount: number | null = null;

  async register(input: RegisterInput): Promise<RegisterResult> {
    this.registerCalls++;
    if (this.failNextRegister) {
      this.failNextRegister = false;
      throw new ProviderError("Mock: ошибка регистрации", "gw_7", false);
    }
    const id = `mock-${randomUUID()}`;
    this.orders.set(id, { id, number: input.orderNumber, amount: input.amountMinor, state: "created", refunded: 0, refundKeys: new Map() });
    if (this.loseNextRegisterResponse) {
      this.loseNextRegisterResponse = false;
      throw new ProviderError("Mock: ответ банка потерян", "network", true);
    }
    return { providerOrderId: id, formUrl: `/mock-bank/${id}` };
  }

  /** Управление «банком» из тестов. */
  setState(id: string, state: NormalizedStatus["state"]) {
    const o = this.orders.get(id);
    if (!o) throw new Error("Нет такого mock-заказа");
    o.state = state;
  }

  async getStatus(ref: StatusRef): Promise<NormalizedStatus> {
    if (this.statusDown) throw new ProviderError("Mock: банк недоступен", "network", true);
    const o = ref.providerOrderId
      ? this.orders.get(ref.providerOrderId)
      : [...this.orders.values()].find((x) => x.number === ref.orderNumber);
    if (!o) throw new ProviderError("Mock: заказ не найден", "gw_6");
    return {
      state: o.state === "paid" && o.refunded >= o.amount ? "refunded" : o.state,
      amountMinor: this.overrideAmount ?? o.amount,
      currency: "643",
      providerOrderNumber: o.number,
      refundedMinor: o.refunded,
      raw: { mock: true },
    };
  }

  async refund(input: RefundInput) {
    this.refundCalls++;
    const lose = this.loseNextRefundResponse;
    this.loseNextRefundResponse = null;
    if (lose === "before") throw new ProviderError("Mock: запрос не дошёл до банка", "network", true);
    const o = this.orders.get(input.providerOrderId);
    if (!o) throw new ProviderError("Mock: заказ не найден", "gw_6");
    // Идемпотентность по ключу: повтор не уменьшает остаток второй раз.
    const prev = o.refundKeys.get(input.externalRefundId);
    if (prev !== undefined) {
      if (prev !== input.amountMinor) throw new ProviderError("Mock: другие данные при том же ключе", "gw_7");
      return { ok: true as const };
    }
    if (o.state !== "paid") throw new ProviderError("Mock: заказ не оплачен", "gw_7");
    if (o.refunded + input.amountMinor > o.amount) throw new ProviderError("Mock: сумма возвратов превышает сумму заказа", "gw_7");
    o.refunded += input.amountMinor;
    o.refundKeys.set(input.externalRefundId, input.amountMinor);
    if (lose === "after") throw new ProviderError("Mock: ответ банка потерян", "network", true);
    return { ok: true as const };
  }
}
