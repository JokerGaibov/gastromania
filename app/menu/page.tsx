import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import { getPublicNavState } from "@/lib/auth/publicNav";
import { getPublicMenu } from "@/lib/menu/public";
import Footer from "../components/Footer";
import PublicHeader from "../components/PublicHeader";
import MenuCatalog from "./MenuCatalog";

export const metadata: Metadata = pageMetadata({
  title: "Меню — Gastromania",
  description:
    "Меню ресторана Gastromania у метро Дубровка: горячие блюда, мангал, салаты, супы, закуски и выпечка. Актуальные блюда и цены.",
  path: "/menu",
});

// Меню читается из Supabase, куда его по расписанию переносит серверная
// синхронизация с iiko. Страница динамическая (cookies сессии), поэтому
// изменения в iiko доходят до гостя сразу после очередной синхронизации.
export default async function MenuPage() {
  const nav = await getPublicNavState();
  const result = await getPublicMenu();

  const categories = result.ok ? result.menu.categories : [];

  return (
    <>
      <main className="bg-[#F5F0E8] min-h-dvh pb-24">
        <PublicHeader {...nav} />

        <div className="max-w-screen-xl mx-auto px-8 lg:px-16 pt-16 lg:pt-20">
          <header className="mb-10 max-w-2xl">
            <span className="label-refined text-[#8C7355] block mb-3">Gastromania</span>
            <h1 className="heading-editorial text-[#0A0A0A] mb-4" style={{ fontSize: "clamp(2.25rem,5vw,3.25rem)" }}>
              Меню
            </h1>
            <p className="text-[#0A0A0A]/55 font-body text-[0.9375rem] leading-relaxed">
              Блюда нашей кухни. Состав и цены актуальны на сегодня — если позиции нет в наличии, мы отметим это.
            </p>
          </header>

          {!result.ok && (
            <div className="rounded-[16px] border border-[#B3564A]/25 bg-[#B3564A]/[0.06] px-5 py-4" role="alert">
              <p className="text-[#B3564A] text-sm font-body">
                Не удалось загрузить меню. Обновите страницу или загляните чуть позже.
              </p>
            </div>
          )}

          {result.ok && categories.length === 0 && (
            <div className="py-16 text-center">
              <p className="font-serif text-[#0A0A0A] text-2xl mb-2">Меню скоро появится</p>
              <p className="text-[#0A0A0A]/45 text-sm font-body mb-8">
                Мы обновляем список блюд. А пока можно забронировать столик.
              </p>
              <Link
                href="/#reservation"
                className="inline-flex items-center justify-center h-12 px-8 rounded-[12px] bg-[#0A0A0A] text-[#F5F0E8] label-refined hover:bg-[#8C7355] transition-colors duration-300"
              >
                Забронировать стол
              </Link>
            </div>
          )}

          {categories.length > 0 && <MenuCatalog categories={categories} />}
        </div>
      </main>
      <Footer />
    </>
  );
}
