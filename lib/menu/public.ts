import fs from "node:fs";
import { createClient } from "@/lib/supabase/server";

// Публичное меню сайта. Читается ТОЛЬКО из Supabase (функция
// get_public_menu), который заполняет серверная синхронизация iiko. Сайт
// никогда не обращается к iiko напрямую: если iiko недоступен, здесь по-
// прежнему лежит последнее успешно синхронизированное меню.

export type PublicMenuItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  weight: number | null;
  measure_unit: string | null;
  // false = блюдо в стоп-листе iiko (или скрыто локально): показываем с
  // пометкой, но заказать нельзя.
  available: boolean;
  available_for_delivery: boolean;
};

export type PublicMenuCategory = { id: string; name: string; items: PublicMenuItem[] };

export type PublicMenu = { categories: PublicMenuCategory[]; syncedAt: string | null };

export type PublicMenuResult = { ok: true; menu: PublicMenu } | { ok: false };

function parse(raw: unknown): PublicMenu | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { categories?: unknown; synced_at?: unknown };
  if (!Array.isArray(obj.categories)) return null;

  const categories: PublicMenuCategory[] = [];
  for (const c of obj.categories as Record<string, unknown>[]) {
    if (!c || typeof c.name !== "string" || !Array.isArray(c.items)) continue;
    const items: PublicMenuItem[] = [];
    for (const i of c.items as Record<string, unknown>[]) {
      if (!i || typeof i.id !== "string" || typeof i.name !== "string") continue;
      const price = Number(i.price);
      if (!Number.isFinite(price)) continue;
      items.push({
        id: i.id,
        name: i.name,
        description: typeof i.description === "string" && i.description.trim() ? i.description : null,
        price,
        image_url: typeof i.image_url === "string" && i.image_url ? i.image_url : null,
        weight: i.weight == null ? null : Number(i.weight),
        measure_unit: typeof i.measure_unit === "string" ? i.measure_unit : null,
        available: i.available !== false,
        available_for_delivery: i.available_for_delivery !== false,
      });
    }
    if (items.length > 0) categories.push({ id: String(c.id), name: c.name, items });
  }
  return { categories, syncedAt: typeof obj.synced_at === "string" ? obj.synced_at : null };
}

export async function getPublicMenu(): Promise<PublicMenuResult> {
  // ТОЛЬКО для локальной проверки интерфейса без базы: в production ветка
  // недостижима (NODE_ENV). Файл делает scripts/iiko-dry-run.ts --fixture.
  if (process.env.NODE_ENV !== "production" && process.env.MENU_FIXTURE_PATH) {
    try {
      const menu = parse(JSON.parse(fs.readFileSync(process.env.MENU_FIXTURE_PATH, "utf8")));
      if (menu) return { ok: true, menu };
    } catch {
      // Падаем дальше на обычное чтение из базы.
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_public_menu");
  if (error) {
    console.error("getPublicMenu: rpc failed", error.message);
    return { ok: false };
  }
  const menu = parse(data);
  return menu ? { ok: true, menu } : { ok: false };
}
