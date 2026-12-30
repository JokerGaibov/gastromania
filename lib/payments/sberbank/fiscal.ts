// Корзина для фискализации (54-ФЗ) в формате orderBundle шлюза Сбербанка.
//
// Включается ТОЛЬКО если в окружении явно задан PAYMENT_FISCAL_MODE=sberbank и
// заполнены все параметры кассы (см. config.ts): ставки НДС, система
// налогообложения, ИНН и так далее модуль не выдумывает. Если касса ресторана
// работает отдельно (PAYMENT_FISCAL_MODE=off), шлюзу корзина не передаётся —
// так чек не формируется дважды разными кассовыми системами.
//
// Формат — по документации шлюза: ffdVersion, receiptType, company
// (email, sno, inn, paymentAddress), payments, total, cartItems.items[]
// (positionId, itemCode, name, quantity, itemPrice, itemAmount, paymentMethod,
// paymentObject, tax.taxType). Для ФФД 1.05 единица — measurementUnit «шт.»,
// предмет расчёта commodity/service; для ФФД 1.2 — quantity.measure «0» (штуки),
// предмет расчёта «1» (товар) / «4» (услуга).

import type { FiscalConfig } from "../config.ts";
import type { FiscalLine } from "../types.ts";

const OBJECT_1_2 = { commodity: "1", service: "4" } as const;

export function buildOrderBundle(cfg: FiscalConfig, lines: FiscalLine[], totalMinor: number) {
  if (lines.length === 0) throw new Error("Пустая корзина для фискализации");
  const sum = lines.reduce((acc, l) => acc + l.amountMinor, 0);
  if (sum !== totalMinor) {
    // Чек, не равный сумме платежа, банк отклонит; лучше упасть до обращения к банку.
    throw new Error(`Сумма позиций чека (${sum}) не равна сумме платежа (${totalMinor})`);
  }
  const is12 = cfg.ffdVersion === "1.2";
  return {
    ffdVersion: cfg.ffdVersion,
    receiptType: "sell",
    company: { email: cfg.companyEmail, sno: cfg.sno, inn: cfg.inn, paymentAddress: cfg.paymentAddress },
    payments: [{ type: 1, sum: totalMinor }],
    total: totalMinor,
    cartItems: {
      items: lines.map((l, i) => {
        const obj = l.kind === "delivery" ? cfg.paymentObjectDelivery : cfg.paymentObjectItems;
        return {
          positionId: String(i + 1),
          itemCode: l.kind === "delivery" ? "delivery" : `item-${i + 1}`,
          name: l.name.slice(0, 128),
          quantity: is12 ? { value: l.quantity, measure: "0" } : { value: l.quantity },
          ...(is12 ? {} : { measurementUnit: "шт." }),
          itemPrice: l.unitPriceMinor,
          itemAmount: l.amountMinor,
          paymentMethod: "full_payment",
          paymentObject: is12 ? OBJECT_1_2[obj] : obj,
          tax: { taxType: l.kind === "delivery" ? cfg.taxTypeDelivery : cfg.taxTypeItems },
        };
      }),
    },
  };
}
