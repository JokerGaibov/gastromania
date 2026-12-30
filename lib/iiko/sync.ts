// Серверная синхронизация внешнего меню iiko → Supabase.
//
// Поток: iikoCloud (только чтение) → нормализация → одна RPC-транзакция в
// Supabase (apply_iiko_menu / apply_iiko_stoplist). Сайт ходит только в
// Supabase и никогда в iiko напрямую.
//
// Гарантии:
//  - параллельные запуски исключены блокировкой в БД (start_menu_sync);
//  - запись атомарна: либо вся пачка, либо ничего. При любой ошибке iiko,
//    пустом или подозрительно урезанном ответе в базе остаётся последнее
//    успешно синхронизированное меню, а блюда не скрываются;
//  - в iiko ничего не записывается.

import { createAdminClient } from "@/lib/supabase/admin";
import { fetchExternalMenu, fetchStopList, resolveContext } from "./client";
import { normalizeMenu, normalizeStopList } from "./normalize";
import type { Json } from "@/types/database";

export type SyncTrigger = "manual" | "cron" | "script";
export type SyncKind = "full" | "stoplist";

export type SyncResult =
  | { status: "success"; kind: SyncKind; runId: string; summary: Record<string, unknown>; warnings: string[] }
  | { status: "skipped"; kind: SyncKind; reason: string }
  | { status: "failed"; kind: SyncKind; runId: string | null; error: string };

// Сообщение об ошибке попадает в журнал и в интерфейс админки. Дополнительно
// вычищаем из него значения секретов на случай, если какая-то библиотека
// вставила их в текст ошибки.
function safeMessage(e: unknown): string {
  let message = e instanceof Error ? e.message : String(e);
  for (const name of ["IIKO_API_KEY", "IIKO_APP_ID", "IIKO_CLIENT_SECRET", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const secret = process.env[name];
    if (secret && secret.length >= 6) message = message.split(secret).join("***");
  }
  return message.slice(0, 500);
}

async function acquire(kind: SyncKind, trigger: SyncTrigger, startedBy?: string | null) {
  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("start_menu_sync", {
    p_kind: kind,
    p_trigger: trigger,
    p_started_by: startedBy ?? null,
  });
  if (error) throw new Error(`Не удалось начать синхронизацию: ${error.message}`);
  return { supabase, runId: data };
}

async function fail(
  supabase: ReturnType<typeof createAdminClient>,
  kind: SyncKind,
  runId: string,
  e: unknown
): Promise<SyncResult> {
  const error = safeMessage(e);
  // Сбой записи журнала не должен скрыть исходную ошибку.
  await supabase.rpc("finish_menu_sync", { p_run_id: runId, p_status: "failed", p_error: error });
  console.error(`iiko sync (${kind}) failed:`, error);
  return { status: "failed", kind, runId, error };
}

// Полная синхронизация: меню + стоп-лист в одной транзакции.
export async function runFullSync(opts: {
  trigger: SyncTrigger;
  startedBy?: string | null;
  // Разрешает сократить меню более чем вдвое (ручное подтверждение).
  force?: boolean;
}): Promise<SyncResult> {
  const kind: SyncKind = "full";
  let acquired;
  try {
    acquired = await acquire(kind, opts.trigger, opts.startedBy);
  } catch (e) {
    return { status: "failed", kind, runId: null, error: safeMessage(e) };
  }
  const { supabase, runId } = acquired;
  if (!runId) return { status: "skipped", kind, reason: "Синхронизация уже выполняется" };

  try {
    const ctx = await resolveContext();
    const [rawMenu, rawStop] = await Promise.all([fetchExternalMenu(ctx), fetchStopList(ctx)]);

    const menu = normalizeMenu(rawMenu);
    const stop = normalizeStopList(rawStop);

    const { data, error } = await supabase.rpc("apply_iiko_menu", {
      p_run_id: runId,
      p_payload: { categories: menu.categories, items: menu.items } as unknown as Json,
      p_stopped: stop as unknown as Json,
      p_force: opts.force ?? false,
    });
    if (error) throw new Error(error.message);

    if (menu.warnings.length > 0) {
      // Предупреждения не делают запуск неуспешным, но владелец должен их
      // видеть (например, «блюдо без цены скрыто»). Запись запуска к этому
      // моменту уже success, поэтому дописываем детали обычным update.
      await supabase
        .from("menu_sync_runs")
        .update({ details: { warnings: menu.warnings.slice(0, 50) } as unknown as Json })
        .eq("id", runId);
    }

    return {
      status: "success",
      kind,
      runId,
      summary: (data ?? {}) as Record<string, unknown>,
      warnings: menu.warnings,
    };
  } catch (e) {
    return fail(supabase, kind, runId, e);
  }
}

// Лёгкая синхронизация только стоп-листа (частый запуск, один запрос к iiko).
export async function runStopListSync(opts: { trigger: SyncTrigger; startedBy?: string | null }): Promise<SyncResult> {
  const kind: SyncKind = "stoplist";
  let acquired;
  try {
    acquired = await acquire(kind, opts.trigger, opts.startedBy);
  } catch (e) {
    return { status: "failed", kind, runId: null, error: safeMessage(e) };
  }
  const { supabase, runId } = acquired;
  if (!runId) return { status: "skipped", kind, reason: "Синхронизация уже выполняется" };

  try {
    const ctx = await resolveContext();
    const stop = normalizeStopList(await fetchStopList(ctx));
    const { data, error } = await supabase.rpc("apply_iiko_stoplist", {
      p_run_id: runId,
      p_stopped: stop as unknown as Json,
    });
    if (error) throw new Error(error.message);
    return { status: "success", kind, runId, summary: (data ?? {}) as Record<string, unknown>, warnings: [] };
  } catch (e) {
    return fail(supabase, kind, runId, e);
  }
}
