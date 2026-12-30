// Привязка проверки доступа к заказу к Next.js (cookies, сессия Supabase).
// Только сервер.

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { ACCESS_COOKIE, ACCESS_TTL_SECS, addTokenToCookie, canAccessOrder, issueAccessToken } from "./access";
import { paymentsConfig, getPaymentStore } from "./runtime";
import type { OrderForPayment } from "./types";

type OrderWithOwner = OrderForPayment & { profile_id: string | null };

/** Выдать гостю/клиенту доступ к только что созданному заказу. Ошибки не мешают оформлению заказа. */
export async function grantOrderAccess(orderId: string): Promise<void> {
  try {
    const cfg = paymentsConfig();
    if (cfg.provider === "off") return;
    const jar = await cookies();
    const value = addTokenToCookie(jar.get(ACCESS_COOKIE)?.value, issueAccessToken(cfg.accessSecret, orderId));
    jar.set(ACCESS_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: ACCESS_TTL_SECS });
  } catch {
    // Платежи не настроены или cookie недоступны: заказ всё равно создан.
  }
}

/**
 * Возвращает заказ, если текущий посетитель вправе им управлять; иначе null
 * (для чужого и несуществующего заказа результат одинаковый).
 */
export async function requireOrderAccess(orderId: string): Promise<OrderWithOwner | null> {
  const cfg = paymentsConfig();
  if (cfg.provider === "off") return null;
  const store = getPaymentStore();
  const order = (await store.getOrder(orderId)) as OrderWithOwner | null;
  if (!order) return null;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  let isAdmin = false;
  if (user) {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    isAdmin = profile?.role === "admin";
  }
  const jar = await cookies();
  const ok = canAccessOrder({
    order: { id: order.id, profile_id: order.profile_id ?? null },
    userId: user?.id ?? null,
    isAdmin,
    cookieValue: jar.get(ACCESS_COOKIE)?.value,
    secret: cfg.accessSecret,
  });
  return ok ? order : null;
}
