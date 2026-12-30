"use client";

import { useMemo } from "react";
import { useCart } from "@/lib/cart/CartContext";
import { smoothScrollTo } from "@/lib/motion";
import { getStickyOffset } from "@/lib/stickyOffset";
import { formatPrice, portionLabel, prettyCategoryName } from "@/lib/menu/format";
import { PlusIcon, MinusIcon } from "../components/reservation/icons";
import CategoryNav from "../components/menu/CategoryNav";
import MenuImage from "../components/menu/MenuImage";
import { useActiveCategory } from "../components/menu/useActiveCategory";

export type DeliveryMenuItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  weight?: number | null;
  measure_unit?: string | null;
};

export type DeliveryMenuCategory = { id: string; name: string; items: DeliveryMenuItem[] };

// Высота липкой навигации по категориям + запас.

function QuantityStepper({ menuItemId }: { menuItemId: string }) {
  const { items, updateQuantity } = useCart();
  const inCart = items.find((i) => i.menuItemId === menuItemId);

  if (!inCart) return null;

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => updateQuantity(menuItemId, inCart.quantity - 1)}
        aria-label="Уменьшить количество"
        className="w-8 h-8 rounded-full border border-[#0A0A0A]/15 flex items-center justify-center text-[#0A0A0A]/60 hover:border-[#8C7355] hover:text-[#0A0A0A] transition-colors duration-300"
      >
        <span className="w-3 h-3">
          <MinusIcon />
        </span>
      </button>
      <span className="w-5 text-center text-[#0A0A0A] font-body text-sm">{inCart.quantity}</span>
      <button
        type="button"
        onClick={() => updateQuantity(menuItemId, inCart.quantity + 1)}
        aria-label="Увеличить количество"
        className="w-8 h-8 rounded-full border border-[#0A0A0A]/15 flex items-center justify-center text-[#0A0A0A]/60 hover:border-[#8C7355] hover:text-[#0A0A0A] transition-colors duration-300"
      >
        <span className="w-3 h-3">
          <PlusIcon />
        </span>
      </button>
    </div>
  );
}

function DishCard({ item }: { item: DeliveryMenuItem }) {
  const { items, addItem } = useCart();
  const inCart = items.find((i) => i.menuItemId === item.id);
  const portion = portionLabel(item.weight, item.measure_unit);

  return (
    <div className="rounded-[18px] border border-[#0A0A0A]/8 bg-white overflow-hidden shadow-[0_4px_16px_-8px_rgba(10,10,10,0.08)] flex flex-col">
      <div className="aspect-[4/3] bg-[#F5F0E8] relative">
        <MenuImage src={item.image_url} alt={item.name} />
      </div>
      <div className="p-5 flex flex-col flex-1">
        <p className="text-[#0A0A0A] font-body font-medium text-[0.9375rem] mb-1">{item.name}</p>
        {item.description && (
          <p className="text-[#0A0A0A]/45 text-xs font-body leading-relaxed mb-4 flex-1 line-clamp-4">{item.description}</p>
        )}
        <div className="flex items-center justify-between mt-auto pt-2">
          <span className="text-[#8C7355] font-body text-sm">
            {formatPrice(item.price)}
            {portion && <span className="text-[#0A0A0A]/35 ml-2 text-xs">{portion}</span>}
          </span>
          {inCart ? (
            <QuantityStepper menuItemId={item.id} />
          ) : (
            <button
              type="button"
              onClick={() =>
                addItem({ menuItemId: item.id, name: item.name, price: item.price, imageUrl: item.image_url })
              }
              className="label-refined text-[#0A0A0A] border border-[#0A0A0A]/15 rounded-[10px] px-4 py-2 hover:border-[#8C7355] hover:text-[#8C7355] transition-colors duration-300"
            >
              Добавить
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DeliveryMenuGrid({ categories }: { categories: DeliveryMenuCategory[] }) {
  const showNav = categories.length > 1;
  const ids = useMemo(() => categories.map((c) => c.id), [categories]);
  const [activeId, setActiveId] = useActiveCategory(ids, "dcat-", showNav);

  return (
    <div>
      {showNav && (
        <div data-sticky-categories className="sticky top-[var(--public-header-h)] z-30 -mx-8 lg:-mx-16 px-8 lg:px-16 py-3 mb-10 bg-[#F5F0E8]/92 backdrop-blur-md border-b border-[#0A0A0A]/8">
          <CategoryNav
            items={categories.map((c) => ({ id: c.id, label: prettyCategoryName(c.name), count: c.items.length }))}
            activeId={activeId}
            onSelect={(id) => {
              setActiveId(id);
              smoothScrollTo(`#dcat-${id}`, getStickyOffset());
            }}
          />
        </div>
      )}

      <div className="flex flex-col gap-14">
        {categories.map((category) => (
          <section key={category.id} id={`dcat-${category.id}`}>
            {showNav && (
              <div className="flex items-end gap-5 mb-6">
                <h2 className="heading-editorial text-[#0A0A0A]" style={{ fontSize: "clamp(1.375rem,2.6vw,1.75rem)" }}>
                  {prettyCategoryName(category.name)}
                </h2>
                <span className="flex-1 h-px bg-[#0A0A0A]/10 mb-2" aria-hidden />
              </div>
            )}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {category.items.map((item) => (
                <DishCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
