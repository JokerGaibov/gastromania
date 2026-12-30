"use client";

import { useEffect, useState } from "react";
import { getStickyOffset } from "@/lib/stickyOffset";

// Какая категория сейчас «текущая» при прокрутке: последняя, чей заголовок
// уже поднялся выше границы от верха окна: высота закреплённой шапки и
// панели категорий (getStickyOffset) плюс небольшой допуск. Считается по положению секций, а не через
// IntersectionObserver: на длинной странице с сотней фото тот запаздывает.
const TOLERANCE = 8;

export function useActiveCategory(ids: string[], domPrefix: string, enabled = true) {
  const [activeId, setActiveId] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    if (!enabled || ids.length === 0) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      let current = ids[0];
      const threshold = getStickyOffset() + TOLERANCE;
      // Короткая последняя секция никогда не поднимется до отметки: страница
      // заканчивается раньше. У самого низа считаем активной последнюю.
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        setActiveId(ids[ids.length - 1]);
        return;
      }
      for (const id of ids) {
        const el = document.getElementById(domPrefix + id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= threshold) current = id;
        else break;
      }
      setActiveId(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ids, domPrefix, enabled]);

  return [activeId, setActiveId] as const;
}
