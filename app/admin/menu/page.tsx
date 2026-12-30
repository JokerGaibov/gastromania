import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { canAccessAdminPanel } from "@/lib/auth/roles";
import { formatPrice, portionLabel, prettyCategoryName } from "@/lib/menu/format";
import { MENU_CATEGORIES } from "./constants";
import StopListToggle from "./StopListToggle";
import DeleteMenuItemButton from "./DeleteMenuItemButton";
import SyncButton from "./SyncButton";
import LocalFlags from "./LocalFlags";
import { PencilIcon } from "../../components/reservation/icons";

export const metadata: Metadata = {
  title: "Меню — Gastromania",
};

const MOSCOW = "Europe/Moscow";

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: MOSCOW,
  }).format(new Date(iso));
}

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  success: { text: "Успешно", cls: "bg-[#3F6B4F]/12 text-[#3F6B4F]" },
  failed: { text: "Ошибка", cls: "bg-[#B3564A]/12 text-[#B3564A]" },
  running: { text: "Выполняется", cls: "bg-[#8C7355]/15 text-[#8C7355]" },
};

const KIND_LABEL: Record<string, string> = { full: "Меню", stoplist: "Стоп-лист" };
const TRIGGER_LABEL: Record<string, string> = { manual: "вручную", cron: "по расписанию", script: "скрипт" };

function Badge({ children, tone }: { children: React.ReactNode; tone: "bronze" | "red" | "gray" | "green" }) {
  const tones = {
    bronze: "bg-[#8C7355]/12 text-[#8C7355]",
    red: "bg-[#B3564A]/12 text-[#B3564A]",
    gray: "bg-[#0A0A0A]/6 text-[#0A0A0A]/50",
    green: "bg-[#3F6B4F]/12 text-[#3F6B4F]",
  };
  return (
    <span className={`label-refined px-2 py-0.5 rounded-full ${tones[tone]}`} style={{ fontSize: "0.5625rem" }}>
      {children}
    </span>
  );
}

export default async function AdminMenuPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/menu");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!canAccessAdminPanel(profile?.role)) redirect("/admin");

  // menu_public_read пускает админа и к неактивным строкам: без этого было
  // бы не найти блюда в стоп-листе.
  const [itemsRes, categoriesRes, linksRes, runsRes] = await Promise.all([
    supabase
      .from("menu_items")
      .select(
        "id, name, description, price, category, image_url, is_active, available_for_delivery, sort_order, source, iiko_in_menu, iiko_stopped, site_hidden, iiko_weight, iiko_measure_unit"
      )
      .order("sort_order", { ascending: true }),
    supabase.from("menu_categories").select("id, name, sort_order, is_in_menu").order("sort_order", { ascending: true }),
    supabase.from("menu_item_categories").select("menu_item_id, category_id, sort_order"),
    supabase
      .from("menu_sync_runs")
      .select("id, kind, trigger, status, started_at, finished_at, added, updated, hidden, stopped, items_total, error, details")
      .order("started_at", { ascending: false })
      .limit(10),
  ]);

  if (itemsRes.error) console.error("AdminMenuPage: failed to load menu_items", itemsRes.error);
  // Если миграция iiko ещё не применена, этих таблиц нет — страница
  // продолжает работать как прежде, без панели синхронизации.
  const syncAvailable = !categoriesRes.error && !runsRes.error;

  const items = itemsRes.data ?? [];
  const iikoItems = items.filter((i) => i.source === "iiko");
  const legacyItems = items.filter((i) => i.source !== "iiko");

  const runs = runsRes.data ?? [];
  const lastFull = runs.find((r) => r.kind === "full" && r.status === "success");
  const lastRun = runs[0];
  const lastWarnings =
    lastFull && lastFull.details && typeof lastFull.details === "object" && "warnings" in lastFull.details
      ? ((lastFull.details as { warnings?: string[] }).warnings ?? [])
      : [];

  const inMenu = iikoItems.filter((i) => i.iiko_in_menu);
  const stopped = inMenu.filter((i) => i.iiko_stopped);
  const hiddenInIiko = iikoItems.filter((i) => !i.iiko_in_menu);

  // Блюда по категориям iiko в порядке iiko. Одно блюдо может лежать в
  // нескольких категориях.
  const itemById = new Map(iikoItems.map((i) => [i.id, i]));
  const sections = (categoriesRes.data ?? [])
    .filter((c) => c.is_in_menu)
    .map((c) => ({
      id: c.id,
      name: c.name,
      items: (linksRes.data ?? [])
        .filter((l) => l.category_id === c.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((l) => itemById.get(l.menu_item_id))
        .filter((i): i is NonNullable<typeof i> => !!i && i.iiko_in_menu),
    }))
    .filter((c) => c.items.length > 0);

  return (
    <div>
      <div className="mb-10">
        <span className="label-refined text-[#8C7355] block mb-2">Персонал</span>
        <h1 className="heading-editorial text-[#0A0A0A]" style={{ fontSize: "clamp(1.75rem,3vw,2.25rem)" }}>
          Меню
        </h1>
      </div>

      {itemsRes.error && (
        <p className="text-[#B3564A] text-sm font-body mb-8">Не удалось загрузить меню. Обновите страницу.</p>
      )}

      {syncAvailable && (
        <section className="rounded-[20px] border border-[#0A0A0A]/8 bg-white p-6 sm:p-8 shadow-[0_4px_16px_-8px_rgba(10,10,10,0.08)] mb-12">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6 mb-8">
            <div className="max-w-xl">
              <h2 className="heading-editorial text-[#0A0A0A] mb-2" style={{ fontSize: "1.375rem" }}>
                Синхронизация с iiko
              </h2>
              <p className="text-[#0A0A0A]/50 text-sm font-body leading-relaxed">
                Меню, цены, фото, описания и стоп-лист ведутся только в iikoWeb. Сайт получает их автоматически, здесь
                их менять не нужно.
              </p>
            </div>
            <SyncButton />
          </div>

          <dl className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            {[
              ["Блюд из iiko", String(inMenu.length)],
              ["В стоп-листе", String(stopped.length)],
              ["Скрыто (нет в меню iiko)", String(hiddenInIiko.length)],
              ["Категорий", String(sections.length)],
              ["Последнее обновление меню", formatWhen(lastFull?.finished_at ?? null)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[14px] bg-[#F5F0E8] px-4 py-3">
                <dt className="label-refined text-[#0A0A0A]/40 mb-1" style={{ fontSize: "0.5625rem" }}>
                  {label}
                </dt>
                <dd className="text-[#0A0A0A] font-body text-sm">{value}</dd>
              </div>
            ))}
          </dl>

          {lastRun && lastRun.status === "failed" && (
            <div className="rounded-[14px] border border-[#B3564A]/25 bg-[#B3564A]/[0.06] px-4 py-3 mb-6" role="alert">
              <p className="text-[#B3564A] text-sm font-body">
                Последний запуск ({formatWhen(lastRun.started_at)}) завершился ошибкой: {lastRun.error ?? "причина не указана"}.
                Сайт продолжает показывать последнее успешно загруженное меню.
              </p>
            </div>
          )}

          {lastWarnings.length > 0 && (
            <details className="mb-6 rounded-[14px] border border-[#8C7355]/25 bg-[#8C7355]/[0.05] px-4 py-3">
              <summary className="cursor-pointer text-sm font-body text-[#8C7355]">
                Замечания к данным iiko: {lastWarnings.length}
              </summary>
              <ul className="mt-3 list-disc pl-5 text-xs font-body text-[#0A0A0A]/60 space-y-1">
                {lastWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}

          <details>
            <summary className="cursor-pointer label-refined text-[#0A0A0A]/45 hover:text-[#0A0A0A] transition-colors">
              Журнал синхронизаций
            </summary>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs font-body">
                <thead>
                  <tr className="text-[#0A0A0A]/40">
                    <th className="py-2 pr-4 font-normal">Когда</th>
                    <th className="py-2 pr-4 font-normal">Что</th>
                    <th className="py-2 pr-4 font-normal">Запуск</th>
                    <th className="py-2 pr-4 font-normal">Статус</th>
                    <th className="py-2 pr-4 font-normal">Итог</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => {
                    const st = STATUS_LABEL[r.status] ?? STATUS_LABEL.running;
                    return (
                      <tr key={r.id} className="border-t border-[#0A0A0A]/8 align-top">
                        <td className="py-2.5 pr-4 whitespace-nowrap text-[#0A0A0A]/70">{formatWhen(r.started_at)}</td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">{KIND_LABEL[r.kind] ?? r.kind}</td>
                        <td className="py-2.5 pr-4 whitespace-nowrap text-[#0A0A0A]/55">{TRIGGER_LABEL[r.trigger] ?? r.trigger}</td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">
                          <span className={`label-refined px-2 py-0.5 rounded-full ${st.cls}`} style={{ fontSize: "0.5625rem" }}>
                            {st.text}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-[#0A0A0A]/60">
                          {r.status === "failed"
                            ? (r.error ?? "ошибка")
                            : r.kind === "full"
                              ? `+${r.added ?? 0} / ~${r.updated ?? 0}, скрыто ${r.hidden ?? 0}, стоп ${r.stopped ?? 0}`
                              : `в стопе ${r.stopped ?? 0}, изменений ${r.updated ?? 0}`}
                        </td>
                      </tr>
                    );
                  })}
                  {runs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-4 text-[#0A0A0A]/45">
                        Синхронизаций ещё не было. Нажмите «Синхронизировать с iiko».
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      {!itemsRes.error && items.length === 0 && (
        <p className="text-[#0A0A0A]/45 text-sm font-body">Меню пока пустое.</p>
      )}

      {/* Блюда iiko: только просмотр + локальные настройки сайта */}
      {sections.length > 0 && (
        <div className="flex flex-col gap-12 mb-16">
          {sections.map((section) => (
            <div key={section.id}>
              <h2 className="label-refined text-[#0A0A0A]/40 mb-4">
                {prettyCategoryName(section.name)} · {section.items.length}
              </h2>
              <div className="grid gap-3">
                {section.items.map((item) => {
                  const portion = portionLabel(item.iiko_weight, item.iiko_measure_unit);
                  return (
                    <div
                      key={item.id}
                      className={`rounded-[16px] border bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 ${
                        item.is_active ? "border-[#0A0A0A]/8" : "border-[#B3564A]/25"
                      }`}
                    >
                      <div className="w-14 h-14 rounded-[10px] bg-[#F5F0E8] overflow-hidden shrink-0">
                        {item.image_url && (
                          <Image src={item.image_url} alt={item.name} width={56} height={56} className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[#0A0A0A] font-body font-medium text-[0.9375rem] mb-1">{item.name}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[#8C7355] font-body text-sm">{formatPrice(item.price)}</span>
                          {portion && <span className="text-[#0A0A0A]/40 text-xs font-body">{portion}</span>}
                          <Badge tone="gray">iiko</Badge>
                          {item.iiko_stopped && <Badge tone="red">Стоп-лист iiko</Badge>}
                          {item.site_hidden && <Badge tone="red">Скрыто на сайте</Badge>}
                        </div>
                      </div>
                      <LocalFlags id={item.id} availableForDelivery={item.available_for_delivery} siteHidden={item.site_hidden} />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {hiddenInIiko.length > 0 && (
        <div className="mb-16">
          <h2 className="label-refined text-[#0A0A0A]/40 mb-4">Убраны из меню iiko · {hiddenInIiko.length}</h2>
          <p className="text-[#0A0A0A]/45 text-xs font-body mb-4">
            Эти блюда больше не приходят из iiko и скрыты на сайте. Они остаются в базе (история заказов) и вернутся
            автоматически, если их снова добавят во внешнее меню.
          </p>
          <ul className="grid gap-2">
            {hiddenInIiko.map((item) => (
              <li key={item.id} className="rounded-[12px] border border-[#0A0A0A]/8 bg-white/60 px-4 py-3 text-sm font-body text-[#0A0A0A]/55">
                {item.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Прежние блюда, внесённые вручную до интеграции с iiko */}
      {legacyItems.length > 0 && (
        <div>
          <h2 className="label-refined text-[#0A0A0A]/40 mb-2">Прежние блюда (не из iiko) · {legacyItems.length}</h2>
          <p className="text-[#0A0A0A]/45 text-xs font-body mb-6 max-w-2xl">
            Эти блюда были внесены на сайте вручную до подключения iiko. На публичных страницах «Меню» и «Доставка» они
            больше не используются, когда меню iiko синхронизировано. Их можно удалить, когда они не нужны.
          </p>
          <div className="grid gap-4">
            {legacyItems.map((item) => (
              <div
                key={item.id}
                className={`rounded-[18px] border bg-white p-5 sm:p-6 shadow-[0_4px_16px_-8px_rgba(10,10,10,0.08)] flex flex-col sm:flex-row sm:items-center gap-5 ${
                  item.is_active ? "border-[#0A0A0A]/8" : "border-[#B3564A]/25"
                }`}
              >
                <div className="w-16 h-16 rounded-[12px] bg-[#F5F0E8] overflow-hidden shrink-0">
                  {item.image_url && (
                    <Image src={item.image_url} alt={item.name} width={64} height={64} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[#0A0A0A] font-body font-medium text-[0.9375rem] mb-1">{item.name}</p>
                  {item.description && (
                    <p className="text-[#0A0A0A]/45 text-xs font-body line-clamp-2">{item.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <p className="text-[#8C7355] font-body text-sm">{item.price} ₽</p>
                    <Badge tone="gray">{MENU_CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category}</Badge>
                    {item.available_for_delivery && <Badge tone="bronze">Доставка</Badge>}
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <StopListToggle id={item.id} isActive={item.is_active} />
                  <Link
                    href={`/admin/menu/${item.id}/edit`}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#0A0A0A]/40 hover:text-[#0A0A0A] hover:bg-[#0A0A0A]/5 transition-colors duration-300"
                    aria-label={`Редактировать ${item.name}`}
                  >
                    <span className="w-4 h-4">
                      <PencilIcon />
                    </span>
                  </Link>
                  <DeleteMenuItemButton id={item.id} name={item.name} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
