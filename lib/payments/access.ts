// Доступ к заказу на странице оплаты и в связанных действиях.
//
// Идентификатор заказа (UUID) — НЕ авторизация. Доступ к оплате имеет:
//   1) владелец заказа — вошедший клиент, чей profile_id совпадает с заказом;
//   2) администратор;
//   3) автор гостевого заказа: при оформлении сервер выдаёт подписанный
//      токен доступа (HMAC-SHA256 от PAYMENT_ACCESS_SECRET, привязан к
//      заказу, срок жизни ограничен) и кладёт его в HttpOnly-cookie. Токен
//      нельзя подобрать или собрать из UUID без серверного секрета.
// Заказ вошедшего клиента гостевым токеном не открывается чужим людям: токен
// проверяется независимо и тоже привязан к конкретному заказу.
// Для чужого и несуществующего заказа ответ одинаковый (нет перебора).

import { createHmac, timingSafeEqual } from "node:crypto";

export const ACCESS_COOKIE = "gm_pay_access";
export const ACCESS_TTL_SECS = 24 * 3600;
const MAX_TOKENS = 8;

const b64 = (buf: Buffer) => buf.toString("base64url");

function sign(secret: string, orderId: string, exp: number): string {
  return b64(createHmac("sha256", secret).update(`${orderId}.${exp}`).digest());
}

/** Токен вида `<orderId>.<exp>.<подпись>`. */
export function issueAccessToken(secret: string, orderId: string, nowMs = Date.now(), ttlSecs = ACCESS_TTL_SECS): string {
  if (secret.length < 32) throw new Error("PAYMENT_ACCESS_SECRET слишком короткий");
  const exp = Math.floor(nowMs / 1000) + ttlSecs;
  return `${orderId}.${exp}.${sign(secret, orderId, exp)}`;
}

export function verifyAccessToken(secret: string, token: string, orderId: string, nowMs = Date.now()): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [id, expStr, sig] = parts;
  if (id !== orderId || !/^\d{1,12}$/.test(expStr)) return false;
  const exp = Number(expStr);
  if (exp * 1000 < nowMs) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(secret, id, exp));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cookie хранит несколько токенов (по одному на заказ), новые вытесняют старые. */
export function addTokenToCookie(current: string | undefined, token: string, nowMs = Date.now()): string {
  const alive = (current ?? "")
    .split(",")
    .filter((t) => {
      const exp = Number(t.split(".")[1]);
      return t && Number.isFinite(exp) && exp * 1000 > nowMs && t.split(".")[0] !== token.split(".")[0];
    });
  return [...alive, token].slice(-MAX_TOKENS).join(",");
}

export type AccessContext = {
  order: { id: string; profile_id: string | null };
  userId: string | null;
  isAdmin: boolean;
  cookieValue: string | undefined;
  secret: string | undefined;
  nowMs?: number;
};

export function canAccessOrder(ctx: AccessContext): boolean {
  if (ctx.isAdmin) return true;
  if (ctx.userId && ctx.order.profile_id && ctx.order.profile_id === ctx.userId) return true;
  if (!ctx.secret || !ctx.cookieValue) return false;
  const now = ctx.nowMs ?? Date.now();
  return ctx.cookieValue.split(",").some((t) => verifyAccessToken(ctx.secret!, t, ctx.order.id, now));
}
