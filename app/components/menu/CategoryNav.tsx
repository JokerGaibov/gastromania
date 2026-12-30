"use client";

import { useEffect, useRef } from "react";

export type CategoryNavItem = { id: string; label: string; count: number };

// Горизонтальная навигация по категориям. Прокручивается внутри себя
// (overflow-x-auto), поэтому страница целиком по горизонтали не ползёт, в
// том числе на узких телефонах. Активная категория подводится в центр
// самой полосы, а не страницы, чтобы не дёргать вертикальный скролл.
export default function CategoryNav({
  items,
  activeId,
  onSelect,
}: {
  items: CategoryNavItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId) return;
    const chip = list.querySelector<HTMLElement>(`[data-cat="${activeId}"]`);
    if (!chip) return;
    const target = chip.offsetLeft - (list.clientWidth - chip.offsetWidth) / 2;
    list.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [activeId]);

  return (
    <nav aria-label="Категории меню" className="min-w-0">
      <div
        ref={listRef}
        className="flex gap-2 overflow-x-auto py-1 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
      >
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              data-cat={item.id}
              aria-current={active ? "true" : undefined}
              onClick={() => onSelect(item.id)}
              className={`label-refined shrink-0 whitespace-nowrap rounded-full border px-4 py-2.5 min-h-11 transition-colors duration-300 ${
                active
                  ? "border-[#8C7355] bg-[#8C7355] text-white"
                  : "border-[#0A0A0A]/12 text-[#0A0A0A]/60 hover:border-[#8C7355] hover:text-[#8C7355]"
              }`}
            >
              {item.label}
              <span className={`ml-2 ${active ? "text-white/70" : "text-[#0A0A0A]/30"}`}>{item.count}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
