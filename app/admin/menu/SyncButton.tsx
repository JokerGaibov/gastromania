"use client";

import { useState, useTransition } from "react";
import { syncMenuFromIiko, type SyncActionResult } from "./actions";

// Кнопка «Синхронизировать с iiko». Результат (счётчики или понятная
// ошибка) показывается рядом. Если сработала защита от резкого сокращения
// меню, предлагается осознанно применить его принудительно.
export default function SyncButton() {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SyncActionResult | null>(null);

  function run(force: boolean) {
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await syncMenuFromIiko(force));
      } catch {
        setResult({ ok: false, error: "Не удалось связаться с сервером. Попробуйте ещё раз." });
      }
    });
  }

  const s = result && result.ok ? result.summary : null;

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => run(false)}
        disabled={pending}
        className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-[12px] bg-[#0A0A0A] text-[#F5F0E8] label-refined hover:bg-[#8C7355] transition-colors duration-300 disabled:opacity-60 w-fit"
      >
        {pending && <span className="w-3.5 h-3.5 rounded-full border-2 border-[#F5F0E8]/40 border-t-[#F5F0E8] animate-spin" />}
        {pending ? "Синхронизируем…" : "Синхронизировать с iiko"}
      </button>

      <div role="status" aria-live="polite">
        {s && (
          <p className="text-[#3F6B4F] text-sm font-body">
            Готово. Добавлено: {String(s.added)}, обновлено: {String(s.updated)}, скрыто: {String(s.hidden_total)}, в
            стоп-листе: {String(s.stopped)}.
            {result && result.ok && result.warnings > 0 && ` Предупреждений: ${result.warnings} (см. журнал).`}
          </p>
        )}
        {result && !result.ok && (
          <div className="flex flex-col gap-3">
            <p className="text-[#B3564A] text-sm font-body">{result.error}</p>
            {result.canForce && (
              <button
                type="button"
                onClick={() => run(true)}
                disabled={pending}
                className="label-refined w-fit rounded-[10px] border border-[#B3564A]/40 px-4 py-2.5 text-[#B3564A] hover:bg-[#B3564A]/8 transition-colors disabled:opacity-60"
              >
                Меню действительно сократили — применить
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
