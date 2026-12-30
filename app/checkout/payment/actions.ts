"use server";

import { createClient } from "@/lib/supabase/server";
import { canAccessAdminPanel } from "@/lib/auth/roles";
import { getPayments } from "@/lib/payments/runtime";
import { requireOrderAccess } from "@/lib/payments/next-access";
import { PaymentError, refundOrder, refreshOrderPayment, startPayment } from "@/lib/payments/service";
import { rubToMinor } from "@/lib/payments/money";
import type { PaymentMethod } from "@/lib/payments/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «Оплатить»: сумма берётся на сервере из заказа, с клиента приходят только id и способ. */
export async function beginPayment(input: { orderId: string; method: PaymentMethod }): Promise<Result<{ url: string }>> {
  if (!UUID.test(input.orderId) || !["sbp", "sberpay", "card"].includes(input.method)) {
    return { ok: false, error: "Некорректный запрос." };
  }
  try {
    // Доступ к заказу: владелец, администратор или гость с подписанным токеном.
    if (!(await requireOrderAccess(input.orderId))) return { ok: false, error: "Заказ не найден." };
    const deps = getPayments();
    if (!deps) return { ok: false, error: "Онлайн-оплата пока недоступна." };
    const res = await startPayment(deps, input);
    return { ok: true, url: res.formUrl };
  } catch (e) {
    if (e instanceof PaymentError) return { ok: false, error: e.message };
    console.error("beginPayment failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "Не удалось начать оплату. Попробуйте ещё раз." };
  }
}

/** Ручная проверка статуса («Я оплатил»): спрашивает банк, а не доверяет клиенту. */
export async function checkPayment(orderId: string): Promise<Result> {
  if (!UUID.test(orderId)) return { ok: false, error: "Некорректный запрос." };
  try {
    if (!(await requireOrderAccess(orderId))) return { ok: false, error: "Заказ не найден." };
    const deps = getPayments();
    if (deps) await refreshOrderPayment(deps, orderId);
    return { ok: true };
  } catch {
    return { ok: false, error: "Не удалось проверить оплату. Попробуйте позже." };
  }
}

/** Возврат: только администратор. Проверяется роль, затем ещё раз внутри функции БД. */
export async function adminRefund(input: { orderId: string; amountRub?: string; reason: string }): Promise<Result> {
  if (!UUID.test(input.orderId)) return { ok: false, error: "Некорректный запрос." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Требуется вход." };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "admin" || !canAccessAdminPanel(profile?.role)) return { ok: false, error: "Возврат доступен только администратору." };
  if (!input.reason.trim()) return { ok: false, error: "Укажите причину возврата." };

  let amountMinor: number | undefined;
  if (input.amountRub?.trim()) {
    try {
      amountMinor = rubToMinor(input.amountRub.trim().replace(",", "."));
    } catch {
      return { ok: false, error: "Некорректная сумма возврата." };
    }
    if (amountMinor <= 0) return { ok: false, error: "Сумма возврата должна быть больше нуля." };
  }
  try {
    const deps = getPayments();
    if (!deps) return { ok: false, error: "Онлайн-оплата не настроена." };
    await refundOrder(deps, { orderId: input.orderId, amountMinor, reason: input.reason, actorId: user.id });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof PaymentError ? e.message : "Не удалось выполнить возврат." };
  }
}
