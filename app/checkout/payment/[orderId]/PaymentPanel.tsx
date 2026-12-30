"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { beginPayment, checkPayment } from "../actions";
import { formatRub } from "@/lib/payments/money";
import { PAYMENT_METHOD_LABEL, type PaymentMethod, type PublicPaymentState } from "@/lib/payments/types";

const HINT: Record<PaymentMethod, string> = {
  sbp: "Оплата в приложении вашего банка по QR-коду или ссылке",
  sberpay: "Оплата в приложении СберБанк Онлайн",
  card: "Данные карты вводятся на защищённой странице банка",
};

type Props = {
  orderId: string;
  orderNumber: number | null;
  state: PublicPaymentState;
  methods: PaymentMethod[];
  returned: string | null;
  isMock: boolean;
};

export default function PaymentPanel({ orderId, orderNumber, state, methods, returned, isMock }: Props) {
  const router = useRouter();
  const [method, setMethod] = useState<PaymentMethod>(methods[0] ?? "sbp");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const [redirecting, setRedirecting] = useState(false);

  function pay() {
    if (busy || redirecting) return; // защита от двойного нажатия на стороне интерфейса
    setError(null);
    startTransition(async () => {
      const res = await beginPayment({ orderId, method });
      if (!res.ok) return setError(res.error);
      setRedirecting(true);
      window.location.assign(res.url);
    });
  }

  function recheck() {
    startTransition(async () => {
      const res = await checkPayment(orderId);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  }

  const card = "rounded-[24px] border border-[#0A0A0A]/8 bg-white shadow-[0_30px_80px_-24px_rgba(10,10,10,0.2)] p-8 sm:p-10";
  const head = (title: string, tone: string = "text-[#0A0A0A]") => (
    <>
      <div className="w-12 h-px bg-[#8C7355] mb-6 mx-auto" />
      <h1 className={`heading-editorial mb-3 text-center ${tone}`} style={{ fontSize: "1.9rem" }}>
        {title}
      </h1>
      {orderNumber !== null && <p className="text-center text-[#8C7355] font-body mb-6">Заказ #{orderNumber}</p>}
    </>
  );
  const note = (text: string) => <p className="text-center text-[#0A0A0A]/60 text-sm font-body leading-relaxed">{text}</p>;
  const link = (href: string, text: string) => (
    <div className="mt-8 text-center">
      <a href={href} className="label-refined text-[#8C7355] hover:text-[#0A0A0A] transition-colors duration-300">
        {text}
      </a>
    </div>
  );

  if (state.kind === "paid") {
    return (
      <div className={card} role="status">
        {head("Оплата прошла успешно", "text-[#3F6B4F]")}
        {note(`Мы получили ${formatRub(state.amountMinor)} и передали заказ в работу. Подтверждение придёт на указанный при заказе email.`)}
        {link("/account/orders", "Мои заказы")}
      </div>
    );
  }
  if (state.kind === "refunded") {
    return (
      <div className={card} role="status">
        {head("Средства возвращены")}
        {note("Возврат оформлен. Деньги вернутся на карту в срок, который определяет ваш банк.")}
        {link("/", "На главную")}
      </div>
    );
  }
  if (state.kind === "unavailable") {
    return (
      <div className={card} role="status">
        {head("Оплата недоступна")}
        {note(state.reason)}
        {link("/", "На главную")}
      </div>
    );
  }
  if (state.kind === "review") {
    return (
      <div className={card} role="status">
        {head("Проверяем платёж")}
        {note("Платёж требует ручной проверки. Мы свяжемся с вами по телефону, указанному в заказе. Повторно платить не нужно.")}
        {link("/", "На главную")}
      </div>
    );
  }
  if (state.kind === "pending") {
    return (
      <div className={card} role="status" aria-live="polite">
        {head("Ожидаем подтверждение оплаты")}
        {note("Банк ещё не подтвердил платёж. Если вы уже оплатили — подождите минуту и нажмите «Проверить оплату». Повторно платить не нужно.")}
        <div className="mt-8 flex flex-col gap-3 items-center">
          <button type="button" onClick={recheck} disabled={busy} className="btn-primary w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#0A0A0A] text-[#F5F0E8] label-refined disabled:opacity-50">
            {busy ? "Проверяем…" : "Проверить оплату"}
          </button>
          {state.formUrl && (
            <a href={state.formUrl} className="label-refined text-[#8C7355] hover:text-[#0A0A0A]">
              Вернуться к оплате
            </a>
          )}
        </div>
        {error && <p className="mt-4 text-center text-[#B3564A] text-sm font-body">{error}</p>}
      </div>
    );
  }

  // payable | failed | expired | cancelled — можно начать оплату заново
  const amount = state.kind === "payable" ? state.amountMinor : null;
  const title =
    state.kind === "failed" ? "Оплата не прошла" : state.kind === "expired" ? "Время на оплату вышло" : state.kind === "cancelled" ? "Оплата отменена" : state.surcharge ? "Доплата по заказу" : "Оплата заказа";
  const sub =
    state.kind === "failed"
      ? "Банк не принял платёж. Деньги не списаны — попробуйте ещё раз или выберите другой способ."
      : state.kind === "expired"
        ? "Платёж не был завершён вовремя. Деньги не списаны — можно начать оплату заново."
        : state.kind === "cancelled"
          ? "Платёж отменён. Деньги не списаны."
          : state.surcharge
            ? "Состав заказа изменился — нужно доплатить разницу."
            : "Выберите удобный способ оплаты.";

  return (
    <div className={card}>
      {head(title, state.kind === "failed" ? "text-[#B3564A]" : "text-[#0A0A0A]")}
      {note(sub)}
      {returned === "fail" && state.kind !== "failed" && null}
      {amount !== null && (
        <>
          <p className="text-center text-[#0A0A0A] font-body text-2xl my-6">{formatRub(amount)}</p>
          <div role="radiogroup" aria-label="Способ оплаты" className="flex flex-col gap-3">
            {methods.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(m)}
                className={`text-left rounded-[16px] border px-5 py-4 transition-colors duration-300 ${method === m ? "border-[#8C7355] bg-[#F5F0E8]" : "border-[#0A0A0A]/10 hover:border-[#0A0A0A]/30"}`}
              >
                <span className="block font-body text-[#0A0A0A]">{PAYMENT_METHOD_LABEL[m]}</span>
                <span className="block text-xs text-[#0A0A0A]/50 font-body mt-1">{HINT[m]}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={pay}
            disabled={busy || redirecting}
            className="btn-primary mt-8 w-full py-4 rounded-full bg-[#0A0A0A] text-[#F5F0E8] label-refined disabled:opacity-50"
          >
            {redirecting ? "Переходим к оплате…" : busy ? "Подготавливаем платёж…" : `Оплатить ${formatRub(amount)}`}
          </button>
          {isMock && <p className="mt-4 text-center text-xs text-[#B3564A] font-body">Тестовый режим: платёж имитируется, реальные деньги не списываются.</p>}
        </>
      )}
      {error && <p role="alert" className="mt-4 text-center text-[#B3564A] text-sm font-body">{error}</p>}
      <p className="mt-6 text-center text-[11px] text-[#0A0A0A]/35 font-body leading-relaxed">
        Данные карты вводятся только на защищённой странице банка и не передаются на сайт.
      </p>
    </div>
  );
}
