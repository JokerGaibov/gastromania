"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { canAccessAdminPanel } from "@/lib/auth/roles";
import { runFullSync } from "@/lib/iiko/sync";
import { MENU_CATEGORIES } from "./constants";

const CATEGORY_VALUES = MENU_CATEGORIES.map((c) => c.value);

export type MenuItemInput = {
  name: string;
  description: string;
  price: number;
  category: string;
  imageUrl: string;
  isActive: boolean;
  availableForDelivery: boolean;
  sortOrder: number;
};

export type ActionResult = { ok: true } | { ok: false; error: string };

async function requireStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, ok: false as const, error: "Требуется вход." };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!canAccessAdminPanel(profile?.role)) {
    return { supabase, ok: false as const, error: "Недостаточно прав." };
  }
  return { supabase, ok: true as const, userId: user.id };
}

// Блюда, пришедшие из iiko, на сайте не редактируются: их единственный
// источник — iikoWeb. Сам запрет стоит в БД (триггер menu_items_iiko_rules),
// эта проверка нужна ради понятного сообщения вместо технической ошибки.
async function isIikoItem(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<boolean> {
  const { data } = await supabase.from("menu_items").select("source").eq("id", id).single();
  return data?.source === "iiko";
}

const IIKO_LOCKED = "Это блюдо синхронизируется из iiko. Измените его в iikoWeb: на сайте оно появится после синхронизации.";

// Mirrors the client-side checks in MenuItemForm.tsx, but this copy is what
// actually gates the write — same "не доверяем клиенту" principle as
// reservation/actions.ts and admin/reservations/actions.ts.
function validate(input: MenuItemInput): string | null {
  if (!input.name.trim()) return "Укажите название.";
  if (!Number.isFinite(input.price) || input.price < 0) return "Укажите корректную цену.";
  if (!CATEGORY_VALUES.includes(input.category as (typeof CATEGORY_VALUES)[number])) {
    return "Выберите категорию.";
  }
  return null;
}

export async function createMenuItem(input: MenuItemInput): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };

  const validationError = validate(input);
  if (validationError) return { ok: false, error: validationError };

  const { error } = await auth.supabase.from("menu_items").insert({
    name: input.name.trim(),
    description: input.description.trim() || null,
    price: input.price,
    category: input.category,
    image_url: input.imageUrl.trim() || null,
    is_active: input.isActive,
    available_for_delivery: input.availableForDelivery,
    sort_order: input.sortOrder,
  });

  if (error) {
    console.error("createMenuItem: insert failed", error);
    return { ok: false, error: "Не удалось создать блюдо. Попробуйте ещё раз." };
  }

  revalidatePath("/admin/menu");
  return { ok: true };
}

export async function updateMenuItem(id: string, input: MenuItemInput): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };
  if (await isIikoItem(auth.supabase, id)) return { ok: false, error: IIKO_LOCKED };

  const validationError = validate(input);
  if (validationError) return { ok: false, error: validationError };

  const { error } = await auth.supabase
    .from("menu_items")
    .update({
      name: input.name.trim(),
      description: input.description.trim() || null,
      price: input.price,
      category: input.category,
      image_url: input.imageUrl.trim() || null,
      is_active: input.isActive,
      available_for_delivery: input.availableForDelivery,
      sort_order: input.sortOrder,
    })
    .eq("id", id);

  if (error) {
    console.error("updateMenuItem: update failed", error);
    return { ok: false, error: "Не удалось сохранить изменения. Попробуйте ещё раз." };
  }

  revalidatePath("/admin/menu");
  return { ok: true };
}

// Separate from updateMenuItem — this is the fast stop-list action on the
// list page itself (spec: "снять блюдо со стоп-листа... меньше чем за пять
// секунд"), not routed through the full edit form.
export async function toggleMenuItemActive(id: string, isActive: boolean): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };
  if (await isIikoItem(auth.supabase, id)) {
    return { ok: false, error: "Стоп-лист блюд из iiko ведётся в iiko и подтягивается автоматически." };
  }

  const { error } = await auth.supabase.from("menu_items").update({ is_active: isActive }).eq("id", id);

  if (error) {
    console.error("toggleMenuItemActive: update failed", error);
    return { ok: false, error: "Не удалось изменить стоп-лист." };
  }

  revalidatePath("/admin/menu");
  return { ok: true };
}

export async function deleteMenuItem(id: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };
  if (await isIikoItem(auth.supabase, id)) {
    return { ok: false, error: "Блюдо из iiko нельзя удалить на сайте: уберите его из внешнего меню в iikoWeb." };
  }

  const { error } = await auth.supabase.from("menu_items").delete().eq("id", id);

  if (error) {
    console.error("deleteMenuItem: delete failed", error);
    return { ok: false, error: "Не удалось удалить блюдо." };
  }

  revalidatePath("/admin/menu");
  return { ok: true };
}

// Локальные настройки сайта для блюд из iiko. Это не данные меню, поэтому
// их менять можно (и синхронизация их не перезаписывает):
//  - availableForDelivery: показывать ли блюдо в доставке;
//  - siteHidden: скрыть блюдо на сайте, не трогая iiko.
// Стоп-лист и исключение из меню в iiko сильнее этих настроек: триггер БД
// считает is_active = «есть в меню iiko И не в стопе И не скрыто на сайте».
export async function updateMenuItemLocalFlags(
  id: string,
  flags: { availableForDelivery?: boolean; siteHidden?: boolean }
): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };

  const patch: { available_for_delivery?: boolean; site_hidden?: boolean } = {};
  if (typeof flags.availableForDelivery === "boolean") patch.available_for_delivery = flags.availableForDelivery;
  if (typeof flags.siteHidden === "boolean") patch.site_hidden = flags.siteHidden;
  if (Object.keys(patch).length === 0) return { ok: false, error: "Нечего сохранять." };

  const { error } = await auth.supabase.from("menu_items").update(patch).eq("id", id);
  if (error) {
    console.error("updateMenuItemLocalFlags: update failed", error);
    return { ok: false, error: "Не удалось сохранить настройку." };
  }

  revalidatePath("/admin/menu");
  revalidatePath("/menu");
  revalidatePath("/delivery");
  return { ok: true };
}

export type SyncActionResult =
  | { ok: true; summary: Record<string, unknown>; warnings: number }
  | { ok: false; error: string; skipped?: boolean; canForce?: boolean };

// Ручной запуск синхронизации с iiko. Только для администратора: проверка
// роли выполняется здесь, на сервере (кнопка в интерфейсе — лишь удобство).
export async function syncMenuFromIiko(force = false): Promise<SyncActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { ok: false, error: auth.error };

  const result = await runFullSync({ trigger: "manual", startedBy: auth.userId, force });

  revalidatePath("/admin/menu");
  revalidatePath("/menu");
  revalidatePath("/delivery");

  if (result.status === "success") {
    return { ok: true, summary: result.summary, warnings: result.warnings.length };
  }
  if (result.status === "skipped") {
    return { ok: false, skipped: true, error: "Синхронизация уже выполняется. Подождите минуту и обновите страницу." };
  }
  return {
    ok: false,
    error: result.error,
    // Защита от резкого сокращения меню можно обойти осознанно.
    canForce: result.error.includes("Подозрительное сокращение"),
  };
}
