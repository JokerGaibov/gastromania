import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import Footer from "../components/Footer";
import DeliveryMenuGrid, { type DeliveryMenuCategory } from "./DeliveryMenuGrid";
import { getPublicMenu } from "@/lib/menu/public";
import CartBar from "./CartBar";
import PublicHeader from "../components/PublicHeader";
import { getPublicNavState } from "@/lib/auth/publicNav";

export const metadata: Metadata = pageMetadata({
  title: "Доставка — Gastromania",
  description:
    "Закажите блюда ресторана Gastromania с доставкой: выберите позиции из меню и оформите заказ на сайте.",
  path: "/delivery",
});


type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

// Каталог доставки — это то же меню, что и на /menu (одна база блюд,
// которую синхронизирует iiko), отфильтрованное по доставке. В заказ идут
// только блюда, которые есть в наличии (не в стоп-листе iiko) и помечены
// доступными для доставки; серверная проверка при оформлении (create_order)
// остаётся последней инстанцией и перепроверяет цену и доступность.
//
// Если меню iiko в базе ещё не синхронизировано (миграция не применена или
// первая синхронизация не выполнялась), показываем прежний каталог из
// menu_items, чтобы работающая доставка не пропала до первого импорта.
async function loadDeliveryCatalog(
  supabase: ServerSupabase
): Promise<{ categories: DeliveryMenuCategory[]; error: boolean }> {
  const result = await getPublicMenu();
  if (result.ok && result.menu.categories.length > 0) {
    const categories = result.menu.categories
      .map((c) => ({
        id: c.id,
        name: c.name,
        items: c.items.filter((i) => i.available && i.available_for_delivery),
      }))
      .filter((c) => c.items.length > 0);
    return { categories, error: false };
  }

  const { data, error } = await supabase
    .from("menu_items")
    .select("id, name, description, price, image_url")
    .eq("available_for_delivery", true)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) return { categories: [], error: true };
  return { categories: data && data.length > 0 ? [{ id: "all", name: "Меню", items: data }] : [], error: false };
}

export default async function DeliveryPage() {
  const nav = await getPublicNavState();
  const supabase = await createClient();

  const [catalog, { data: settings }] = await Promise.all([
    loadDeliveryCatalog(supabase),
    supabase
      .from("delivery_settings")
      .select("is_delivery_enabled, min_order_amount, delivery_fee, free_delivery_from, zones")
      .eq("id", 1)
      .single(),
  ]);
  const { categories, error } = catalog;
  const hasItems = categories.some((c) => c.items.length > 0);

  const deliveryEnabled = settings?.is_delivery_enabled ?? true;
  const zones = Array.isArray(settings?.zones) ? (settings!.zones as string[]) : [];

  return (
    <>
      <main className="bg-[#F5F0E8] min-h-dvh pb-28">
        <PublicHeader {...nav} />

        <div className="max-w-screen-xl mx-auto px-8 lg:px-16 py-16 lg:py-20">
          <div className="mb-10">
            <span className="label-refined text-[#8C7355] block mb-3">Доставка</span>
            <h1 className="heading-editorial text-[#0A0A0A] mb-4" style={{ fontSize: "clamp(2rem,4vw,2.75rem)" }}>
              Меню на заказ
            </h1>
            {zones.length > 0 && (
              <p className="text-[#0A0A0A]/45 text-sm font-body">Доставляем: {zones.join(", ")}</p>
            )}
            {settings && (
              <p className="text-[#0A0A0A]/45 text-sm font-body">
                Минимальный заказ — {settings.min_order_amount} ₽
              </p>
            )}
          </div>

          {!deliveryEnabled && (
            <div className="rounded-[16px] border border-[#B3564A]/25 bg-[#B3564A]/[0.06] px-5 py-4 mb-10">
              <p className="text-[#B3564A] text-sm font-body">
                Доставка сейчас недоступна. Загляните позже или забронируйте столик в зале.
              </p>
            </div>
          )}

          {error && (
            <p className="text-[#B3564A] text-sm font-body">Не удалось загрузить меню. Обновите страницу.</p>
          )}

          {!error && !hasItems && (
            <p className="text-[#0A0A0A]/45 text-sm font-body">Меню на доставку скоро появится.</p>
          )}

          {!error && deliveryEnabled && hasItems && <DeliveryMenuGrid categories={categories} />}
        </div>
      </main>
      <Footer />
      <CartBar
        settings={{
          deliveryFee: settings?.delivery_fee ?? 0,
          freeDeliveryFrom: settings?.free_delivery_from ?? null,
          minOrderAmount: settings?.min_order_amount ?? 0,
        }}
      />
    </>
  );
}
