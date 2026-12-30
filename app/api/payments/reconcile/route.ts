import { NextResponse, type NextRequest } from "next/server";
import { getPayments } from "@/lib/payments/runtime";
import { reconcile, safeEqual } from "@/lib/payments/service";

// Сверка зависших платежей и недоделанных возвратов.
// Доступ как у /api/iiko/sync: заголовок Authorization: Bearer <CRON_SECRET>.
// Расписание НЕ настроено: включается отдельным шагом после проверки
// (pg_cron/pg_net, cron Яндекс Cloud или Vercel).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "Не настроено (нет CRON_SECRET)" }, { status: 503 });
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let deps;
  try {
    deps = getPayments();
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "config" }, { status: 503 });
  }
  if (!deps) return NextResponse.json({ ok: true, skipped: "платежи выключены" });
  const result = await reconcile(deps);
  return NextResponse.json({ ok: true, ...result });
}

export const GET = handle;
export const POST = handle;
