"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminRefund } from "../../checkout/payment/actions";

// Возврат по оплаченному заказу (полный или частичный). Видна только администратору
// (страница админки), а само действие ещё раз проверяет роль на сервере и в БД.
export default function RefundControl({ orderId, paidRub, refundedRub }: { orderId: string; paidRub: number; refundedRub: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const left = Math.max(paidRub - refundedRub, 0);

  if (left <= 0) {
    return <p className="mt-4 text-xs text-[#0A0A0A]/45 font-body">Оплаченная сумма возвращена полностью.</p>;
  }

  function submit() {
    setError(null);
    const full = !amount.trim();
    if (!reason.trim()) return setError("Укажите причину возврата.");
    const text = full ? `Вернуть ${left} ₽ (полностью)?` : `Вернуть ${amount} ₽?`;
    if (!window.confirm(`${text} Действие нельзя отменить.`)) return;
    start(async () => {
      const res = await adminRefund({ orderId, amountRub: amount, reason });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      setAmount("");
      setReason("");
      router.refresh();
    });
  }

  return (
    <div className="mt-4 pt-3 border-t border-[#0A0A0A]/8">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="label-refined text-[#B3564A] hover:text-[#0A0A0A] transition-colors" style={{ fontSize: "0.625rem" }}>
          Оформить возврат
        </button>
      ) : (
        <div className="flex flex-col gap-3 max-w-sm">
          <label className="text-xs text-[#0A0A0A]/60 font-body">
            Сумма, ₽ (пусто — вернуть всё, доступно {left} ₽)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-[#0A0A0A]/15 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs text-[#0A0A0A]/60 font-body">
            Причина
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className="mt-1 w-full rounded-lg border border-[#0A0A0A]/15 px-3 py-2 text-sm" />
          </label>
          {error && <p role="alert" className="text-xs text-[#B3564A]">{error}</p>}
          <div className="flex gap-4">
            <button type="button" disabled={pending} onClick={submit} className="label-refined text-[#B3564A] disabled:opacity-50" style={{ fontSize: "0.625rem" }}>
              {pending ? "Отправляем…" : "Вернуть деньги"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="label-refined text-[#0A0A0A]/50" style={{ fontSize: "0.625rem" }}>
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
