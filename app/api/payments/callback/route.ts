import { NextResponse, type NextRequest } from "next/server";
import { getPayments } from "@/lib/payments/runtime";
import { handleCallback } from "@/lib/payments/service";

// Серверное уведомление Сбербанка о событии по платежу
// (POST {mdOrder, orderNumber, operation, status}). У уведомления нет подписи,
// поэтому доступ — по секретному токену в адресе, а факт оплаты ВСЕГДА
// подтверждается отдельным запросом к банку (см. lib/payments/service.ts).
// Тело ответа ничего не раскрывает; 200 — «принято», иначе банк повторит доставку.
// Токен лежит в адресе и может попасть в журналы балансировщика: храните его как секрет,
// меняйте при подозрении на утечку, не используйте то же значение, что CRON_SECRET.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  let deps;
  try {
    deps = getPayments();
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  if (!deps) return NextResponse.json({ ok: false }, { status: 404 });

  // Уведомление — маленький JSON; большие тела не читаем.
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  let body: Record<string, unknown> = {};
  try {
    const ct = request.headers.get("content-type") ?? "";
    // По документации шлюза уведомление приходит методом POST с JSON.
    if (!ct.includes("application/json")) return NextResponse.json({ ok: false }, { status: 415 });
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const token = request.nextUrl.searchParams.get("token");
  try {
    const res = await handleCallback(deps, token, body);
    return NextResponse.json({ ok: res.http === 200 }, { status: res.http });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
