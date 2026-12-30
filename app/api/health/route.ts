import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

// Проверка состояния приложения для Docker HEALTHCHECK, балансировщика и
// мониторинга. Не зависит от конкретного облака.
//
//   GET /api/health          — «живость»: процесс отвечает. Без обращений к
//                              внешним сервисам, поэтому отвечает мгновенно и
//                              доступна без авторизации. Не раскрывает ни версий,
//                              ни адресов, ни настроек.
//   GET /api/health?deep=1   — «готовность»: дополнительно проверяет путь
//                              приложение → API Supabase → PostgREST → база.
//                              Делает исходящий запрос, поэтому требует
//                              `Authorization: Bearer ${CRON_SECRET}`, чтобы
//                              снаружи её нельзя было использовать для нагрузки.
//
// Код ответа: 200 — всё в порядке, 503 — приложение живо, но зависимость
// недоступна (мониторингу стоит оповестить, а контейнер перезапускать не нужно).

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const DEEP_TIMEOUT_MS = 3000;

function hasValidToken(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function checkDatabase(): Promise<"ok" | "fail" | "not_configured"> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return "not_configured";
  try {
    // Лёгкий запрос через публичный API: проверяет шлюз, PostgREST и базу
    // теми же правами, что и сайт (роль anon, RLS включён).
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/menu_items?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DEEP_TIMEOUT_MS),
    });
    return res.ok ? "ok" : "fail";
  } catch {
    return "fail";
  }
}

export async function GET(request: NextRequest) {
  const time = new Date().toISOString();

  if (request.nextUrl.searchParams.get("deep") !== "1") {
    return NextResponse.json({ status: "ok", time }, { headers: NO_STORE });
  }

  if (!hasValidToken(request)) {
    return NextResponse.json({ status: "unauthorized" }, { status: 401, headers: NO_STORE });
  }

  const database = await checkDatabase();
  const healthy = database === "ok";
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded", time, checks: { database } },
    { status: healthy ? 200 : 503, headers: NO_STORE },
  );
}
