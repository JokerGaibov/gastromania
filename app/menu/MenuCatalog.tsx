"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { smoothScrollTo } from "@/lib/motion";
import { getStickyOffset } from "@/lib/stickyOffset";
import { formatPrice, normalizeSearch, portionLabel, prettyCategoryName } from "@/lib/menu/format";
import type { PublicMenuCategory, PublicMenuItem } from "@/lib/menu/public";
import CategoryNav from "../components/menu/CategoryNav";
import MenuImage from "../components/menu/MenuImage";
import { useActiveCategory } from "../components/menu/useActiveCategory";

// Высота липкой полосы навигации + запас, чтобы заголовок категории после
// прокрутки не оказывался под ней.

function DishCard({ item, categoryId, priority }: { item: PublicMenuItem; categoryId: string; priority: boolean }) {
  const portion = portionLabel(item.weight, item.measure_unit);

  return (
    <li
      data-cat-item={categoryId}
      className="rounded-[18px] border border-[#0A0A0A]/8 bg-white overflow-hidden shadow-[0_4px_16px_-8px_rgba(10,10,10,0.08)] flex flex-col"
    >
      <div className="aspect-[4/3] relative bg-[#F5F0E8]">
        <MenuImage src={item.image_url} alt={item.name} dimmed={!item.available} priority={priority} />
        {!item.available && (
          <span className="absolute left-3 top-3 label-refined rounded-full bg-[#0A0A0A]/80 px-3 py-1.5 text-[#F5F0E8]">
            Временно нет в наличии
          </span>
        )}
      </div>
      <div className="p-5 flex flex-col flex-1">
        <h3 className="text-[#0A0A0A] font-body font-medium text-[0.9375rem] leading-snug mb-2">{item.name}</h3>
        {item.description && (
          <p className="text-[#0A0A0A]/50 text-xs font-body leading-relaxed line-clamp-4 mb-4">{item.description}</p>
        )}
        <div className="mt-auto pt-2 flex items-baseline justify-between gap-3">
          <span
            className={`font-serif text-[1.25rem] ${item.available ? "text-[#8C7355]" : "text-[#0A0A0A]/30 line-through decoration-[#0A0A0A]/20"}`}
          >
            {formatPrice(item.price)}
          </span>
          {portion && <span className="text-[#0A0A0A]/40 text-xs font-body">{portion}</span>}
        </div>
      </div>
    </li>
  );
}

export default function MenuCatalog({ categories }: { categories: PublicMenuCategory[] }) {
  const [query, setQuery] = useState("");

  const q = normalizeSearch(query);

  // Поиск по названию и составу. Блюдо в нескольких группах показывается в
  // каждой, но это одна и та же карточка в данных.
  const visible = useMemo(() => {
    if (!q) return categories;
    return categories
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => normalizeSearch(`${i.name} ${i.description ?? ""}`).includes(q)),
      }))
      .filter((c) => c.items.length > 0);
  }, [categories, q]);

  const total = visible.reduce((sum, c) => sum + c.items.length, 0);

  // Подсветка текущей категории при прокрутке (при поиске отключена).
  const ids = useMemo(() => visible.map((c) => c.id), [visible]);
  const [activeId, setActiveId] = useActiveCategory(ids, "cat-", !q);

  const select = (id: string) => {
    setActiveId(id);
    smoothScrollTo(`#cat-${id}`, getStickyOffset());
  };

  return (
    <div>
      <div data-sticky-categories className="sticky top-[var(--public-header-h)] z-30 -mx-8 lg:-mx-16 px-8 lg:px-16 py-3 bg-[#F5F0E8]/92 backdrop-blur-md border-b border-[#0A0A0A]/8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
          <div className="min-w-0 lg:flex-1">
            <CategoryNav
              items={visible.map((c) => ({ id: c.id, label: prettyCategoryName(c.name), count: c.items.length }))}
              activeId={q ? null : activeId}
              onSelect={select}
            />
          </div>
          <label className="relative block lg:w-72 shrink-0">
            <span className="sr-only">Поиск по меню</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Найти блюдо"
              autoComplete="off"
              className="w-full h-11 rounded-full border border-[#0A0A0A]/12 bg-white px-5 text-sm font-body text-[#0A0A0A] placeholder:text-[#0A0A0A]/35 focus:outline-none focus:border-[#8C7355] focus:ring-2 focus:ring-[#8C7355]/20 transition-colors"
            />
          </label>
        </div>
      </div>

      <div className="pt-10 flex flex-col gap-16">
        {q && (
          <p className="text-[#0A0A0A]/45 text-sm font-body -mb-8" role="status">
            {total > 0 ? `Найдено блюд: ${total}` : ""}
          </p>
        )}

        {visible.length === 0 && (
          <div className="py-16 text-center" role="status">
            <p className="font-serif text-[#0A0A0A] text-xl mb-2">Ничего не нашли</p>
            <p className="text-[#0A0A0A]/45 text-sm font-body mb-6">Попробуйте другое слово или сбросьте поиск.</p>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="label-refined text-[#0A0A0A] border border-[#0A0A0A]/15 rounded-[10px] px-5 py-3 hover:border-[#8C7355] hover:text-[#8C7355] transition-colors"
            >
              Показать всё меню
            </button>
          </div>
        )}

        {visible.map((category, ci) => (
          <section key={category.id} id={`cat-${category.id}`} aria-labelledby={`cat-title-${category.id}`}>
            <div className="flex items-end gap-5 mb-7">
              <h2
                id={`cat-title-${category.id}`}
                className="heading-editorial text-[#0A0A0A]"
                style={{ fontSize: "clamp(1.5rem,3vw,2rem)" }}
              >
                {prettyCategoryName(category.name)}
              </h2>
              <span className="flex-1 h-px bg-[#0A0A0A]/10 mb-2" aria-hidden />
              <span className="label-refined text-[#0A0A0A]/35 mb-1">{category.items.length}</span>
            </div>
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {category.items.map((item, ii) => (
                <DishCard key={item.id} item={item} categoryId={category.id} priority={ci === 0 && ii < 3 && !q} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-20 rounded-[20px] border border-[#8C7355]/25 bg-white/60 px-8 py-10 text-center">
        <p className="font-serif text-[#0A0A0A] text-2xl mb-2">Хотите заказать домой?</p>
        <p className="text-[#0A0A0A]/50 text-sm font-body mb-6">Выберите блюда и оформите заказ с доставкой.</p>
        <Link
          href="/delivery"
          className="inline-flex items-center justify-center h-12 px-8 rounded-[12px] bg-[#0A0A0A] text-[#F5F0E8] label-refined hover:bg-[#8C7355] transition-colors duration-300"
        >
          Перейти к доставке
        </Link>
      </div>
    </div>
  );
}
