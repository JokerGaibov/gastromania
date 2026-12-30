import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runFullSync, runStopListSync } from "@/lib/iiko/sync";

// Endpoint для автоматической синхронизации меню iiko по расписанию.
//
//   GET|POST /api/iiko/sync?kind=full       — меню + стоп-лист (раз в ~10 минут)
//   GET|POST /api/iiko/sync?kind=stoplist   — только стоп-лист (раз в 1–2 минуты)
//
// Доступ только по секрету: заголовок `Authorization: Bearer <CRON_SECRET>`
// (именно так cron Vercel и pg_net из Supabase передают секрет). Если
// CRON_SECRET не задан, endpoint закрыт полностью: он никогда не работает
// «без пароля». Ручной запуск из админки идёт не сюда, а через server action
// с проверкой роли admin.
//
// Ответ не содержит секретов и токенов: только статус и счётчики.

export const dynamic = "force-dynamic";
// Полная синхронизация — несколько запросов к iiko и одна транзакция в БД.
export const maxDuration = 60;

function authorized(request: NextRequest): boolean | "not-configured" {
  const secret = process.env.CRON_SECRET;
  if (!secret) return "not-configured";

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  // Сравнение за постоянное время: длина секрета не должна определяться по
  // времени ответа.
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(request: NextRequest) {
  const auth = authorized(request);
  if (auth === "not-configured") {
    return NextResponse.json({ ok: false, error: "Синхронизация не настроена (нет CRON_SECRET)" }, { status: 503 });
  }
  if (!auth) {
    return NextResponse.json({ ok: false, error: "Нет доступа" }, { status: 401 });
  }

  const kind = request.nextUrl.searchParams.get("kind") === "stoplist" ? "stoplist" : "full";
  const result = kind === "stoplist" ? await runStopListSync({ trigger: "cron" }) : await runFullSync({ trigger: "cron" });

  if (result.status === "success") {
    return NextResponse.json({ ok: true, kind, summary: result.summary, warnings: result.warnings.length });
  }
  if (result.status === "skipped") {
    // Другой запуск ещё идёт: для расписания это не ошибка.
    return NextResponse.json({ ok: true, kind, skipped: true, reason: result.reason }, { status: 202 });
  }
  return NextResponse.json({ ok: false, kind, error: result.error }, { status: 502 });
}

export const GET = handle;
export const POST = handle;
