// Преобразование ответов iikoCloud в строки для Supabase. Только чистые
// функции: без сети, без env и без импортов, чтобы их можно было
// тестировать отдельно (lib/iiko/normalize.test.ts) и запускать в
// scripts/iiko-dry-run.ts без поднятия Next.js.
//
// Правило: не придумываем отсутствующих данных. Нет фото — null, нет
// описания — null, нет веса — null.

// ---- Что отдаёт iiko (только используемые поля) ---------------------------

export type RawSizePrice = {
  sizeId?: string | null;
  sizeName?: string | null;
  isDefault?: boolean;
  price?: number | null;
  buttonImageUrl?: string | null;
  weight?: number | null;
  sku?: string | null;
  menuItemSizeId?: string | null;
  isHidden?: boolean;
};

export type RawMenuItem = {
  productId?: string | null;
  menuItemId?: string | null;
  name?: string | null;
  description?: string | null;
  isHidden?: boolean;
  sizePrices?: RawSizePrice[] | null;
  modifierGroups?: unknown[] | null;
};

export type RawGroup = {
  id?: string | null;
  name?: string | null;
  isHidden?: boolean;
  items?: RawMenuItem[] | null;
};

export type RawProduct = { id?: string; measureUnit?: string | null };

export type RawExternalMenu = {
  itemsGroups?: RawGroup[] | null;
  products?: RawProduct[] | null;
};

export type RawStopListResponse = {
  terminalGroupStopLists?:
    | {
        items?: { items?: { productId?: string; sizeId?: string | null; balance?: number | null }[] | null }[] | null;
      }[]
    | null;
};

// ---- Что уходит в Supabase (формат apply_iiko_menu / apply_iiko_stoplist) --

export type SyncCategory = { iiko_group_id: string; name: string; sort_order: number };

export type SyncItem = {
  iiko_key: string;
  product_id: string;
  size_id: string | null;
  menu_item_id: string | null;
  sku: string | null;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  weight: number | null;
  measure_unit: string | null;
  sort_order: number;
  modifiers: unknown[];
  in_menu: boolean;
  groups: { iiko_group_id: string; sort_order: number }[];
};

export type SyncStopEntry = { product_id: string; size_id: string | null; balance: number };

export type NormalizedMenu = {
  categories: SyncCategory[];
  items: SyncItem[];
  // Нефатальные замечания: позиция без цены, без названия и т.п. Попадают в
  // журнал синхронизации, чтобы владелец видел, что именно не так в iiko.
  warnings: string[];
};

// ---- Вспомогательное --------------------------------------------------------

function clean(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  return t ? t : null;
}

// Принимаем только https-ссылки на фото: http-картинка на https-сайте
// блокируется браузером, а произвольная схема (javascript:, data:) в
// image_url недопустима вовсе.
function safeImageUrl(url: string | null | undefined): string | null {
  const t = clean(url);
  if (!t) return null;
  try {
    const u = new URL(t);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function positiveNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ---- Меню -------------------------------------------------------------------

// Один продукт может встречаться в нескольких группах (в диагностике так
// лежал «Картофель бэби с курдюком»). Карточка при этом одна: ключ строки —
// productId (для многоразмерных блюд productId:размер), а принадлежность к
// группам копится в groups. Поля блюда берутся из первого вхождения.
export function normalizeMenu(raw: RawExternalMenu): NormalizedMenu {
  if (!raw || !Array.isArray(raw.itemsGroups)) {
    throw new Error("Ответ iiko не содержит itemsGroups: формат меню не распознан");
  }

  const unitByProduct = new Map<string, string>();
  for (const p of raw.products ?? []) {
    if (p?.id && clean(p.measureUnit)) unitByProduct.set(p.id, clean(p.measureUnit) as string);
  }

  const warnings: string[] = [];
  const categories: SyncCategory[] = [];
  const byKey = new Map<string, SyncItem>();
  let globalOrder = 0;

  raw.itemsGroups.forEach((group, groupIndex) => {
    const groupId = clean(group?.id);
    const groupName = clean(group?.name);
    if (!groupId || !groupName) {
      warnings.push(`Группа №${groupIndex + 1} без id или названия пропущена`);
      return;
    }
    // Скрытая группа во внешнем меню не показывается гостям вовсе.
    if (group.isHidden) return;

    categories.push({ iiko_group_id: groupId, name: groupName, sort_order: categories.length });

    (group.items ?? []).forEach((item, itemIndex) => {
      const productId = clean(item?.productId);
      const name = clean(item?.name);
      if (!productId || !name) {
        warnings.push(`Позиция №${itemIndex + 1} в группе «${groupName}» без productId или названия пропущена`);
        return;
      }

      const sizes = (item.sizePrices ?? []).filter((s) => s && !s.isHidden);
      if (sizes.length === 0) {
        warnings.push(`«${name}»: нет доступных размеров/цены, позиция пропущена`);
        return;
      }

      sizes.forEach((size) => {
        const multi = sizes.length > 1;
        const sizeKey = multi ? clean(size.sizeId) ?? clean(size.menuItemSizeId) ?? clean(size.sizeName) : null;
        const key = sizeKey ? `${productId}:${sizeKey}` : productId;

        const link = { iiko_group_id: groupId, sort_order: itemIndex };
        const existing = byKey.get(key);
        if (existing) {
          if (!existing.groups.some((g) => g.iiko_group_id === groupId)) existing.groups.push(link);
          return;
        }

        const price = positiveNumber(size.price);
        let inMenu = !item.isHidden;
        if (price === null) {
          // Без цены продавать нельзя: оставляем строку скрытой, а не
          // выдумываем цену и не теряем позицию.
          inMenu = false;
          warnings.push(`«${name}»: цена не задана или равна нулю, позиция скрыта`);
        }

        const sizeName = clean(size.sizeName);
        byKey.set(key, {
          iiko_key: key,
          product_id: productId,
          size_id: sizeKey,
          menu_item_id: clean(item.menuItemId),
          sku: clean(size.sku),
          name: multi && sizeName ? `${name} · ${sizeName}` : name,
          description: clean(item.description),
          price: price ?? 0,
          image_url: safeImageUrl(size.buttonImageUrl),
          weight: positiveNumber(size.weight),
          measure_unit: unitByProduct.get(productId) ?? null,
          sort_order: globalOrder++,
          modifiers: Array.isArray(item.modifierGroups) ? item.modifierGroups : [],
          in_menu: inMenu,
          groups: [link],
        });
      });
    });
  });

  return { categories, items: [...byKey.values()], warnings };
}

// ---- Стоп-лист --------------------------------------------------------------

// Структура ответа: terminalGroupStopLists[] → items[] (по терминальным
// группам) → items[] (позиции). Позиция в стопе, если остаток <= 0.
// Если в нескольких терминальных группах разные остатки, берём наименьший:
// лучше временно не продать, чем продать то, чего нет.
export function normalizeStopList(raw: RawStopListResponse): SyncStopEntry[] {
  if (!raw || !Array.isArray(raw.terminalGroupStopLists)) {
    // Пустой массив — это нормальный ответ «стоп-листа нет». А вот
    // отсутствие самого поля означает неузнанный формат: молча считать это
    // «всё в наличии» нельзя.
    throw new Error("Ответ iiko не содержит terminalGroupStopLists: формат стоп-листа не распознан");
  }

  const merged = new Map<string, SyncStopEntry>();
  for (const org of raw.terminalGroupStopLists) {
    for (const terminal of org?.items ?? []) {
      for (const entry of terminal?.items ?? []) {
        const productId = clean(entry?.productId);
        if (!productId) continue;
        const sizeId = clean(entry.sizeId);
        const balance = Number(entry.balance ?? 0);
        const key = `${productId}:${sizeId ?? ""}`;
        const prev = merged.get(key);
        if (!prev || balance < prev.balance) {
          merged.set(key, { product_id: productId, size_id: sizeId, balance: Number.isFinite(balance) ? balance : 0 });
        }
      }
    }
  }
  return [...merged.values()];
}
