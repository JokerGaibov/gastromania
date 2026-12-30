// Диагностика iikoCloud API. ТОЛЬКО чтение, ничего не пишет ни в iiko, ни в Supabase.
// Запуск: node --env-file=.env.local scripts/test-iiko.ts
// Ключ IIKO_API_KEY и токен доступа никогда не печатаются.

const BASE = "https://api-ru.iiko.services";

// Ответы iiko диагностический скрипт читает свободно, без схемы.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const apiKey = process.env.IIKO_API_KEY; // в iiko это apiKey
const appId = process.env.IIKO_APP_ID;
const clientSecret = process.env.IIKO_CLIENT_SECRET;
if (!apiKey || !appId || !clientSecret) {
  console.error("Нужны IIKO_API_KEY, IIKO_APP_ID и IIKO_CLIENT_SECRET в .env.local");
  process.exit(1);
}

let token = "";

// Единая обёртка. В сообщения об ошибках попадают только код и описание от iiko,
// тело запроса (где может быть ключ) не печатается никогда.
async function call(path: string, body: Json, withAuth = true): Promise<Json> {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(withAuth ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: Json = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const e = `${path} -> HTTP ${res.status} ${data.error ?? ""} ${data.errorDescription ?? data.raw ?? ""}`;
    throw new Error(e.trim());
  }
  return data;
}

const hr = (t: string) => console.log(`\n=== ${t} ===`);

async function main() {
  // 1. Авторизация
  hr("1. Авторизация");
  const auth = await call("/api/v2/access_token", { apiKey, appId, clientSecret }, false);
  token = auth.token;
  console.log(token ? "OK, токен получен (не печатается)" : "НЕТ токена в ответе");
  if (!token) return;

  // 2. Организации
  hr("2. Организации");
  const orgs = await call("/api/1/organizations", {});
  const list: Json[] = orgs.organizations ?? [];
  for (const o of list) console.log(`- ${o.name} | organizationId: ${o.id}`);
  if (!list.length) return;
  const org = list[0];
  if (list.length > 1) console.log(`(организаций несколько, дальше используется первая: ${org.name})`);

  // 3. Внешние меню и ценовые категории
  hr("3. Внешние меню");
  const menus = await call("/api/2/menu", {});
  const ext: Json[] = menus.externalMenus ?? [];
  const cats: Json[] = menus.priceCategories ?? [];
  for (const m of ext) console.log(`- меню: ${m.name} | externalMenuId: ${m.id}`);
  if (!ext.length) console.log("Внешних меню нет (проверьте, что в интеграции iikoWeb выбрано «Внешнее меню»)");
  console.log(cats.length ? "Ценовые категории:" : "Ценовых категорий нет");
  for (const c of cats) console.log(`- ${c.name} | priceCategoryId: ${c.id}`);

  // 4. Структура меню (Menu V3), по 2 безопасных примера
  for (const m of ext.slice(0, 3)) {
    hr(`4. Структура меню «${m.name}»`);
    try {
      const menu = await call("/api/menu/v3/by_id", {
        externalMenuId: m.id,
        organizationId: org.id,
        ...(cats[0] ? { priceCategoryId: cats[0].id } : {}),
      });
      const groups: Json[] = menu.itemsGroups ?? [];
      const items = groups.flatMap((g) => (g.items ?? []).map((i: Json) => ({ ...i, _group: g.name })));
      const catById = new Map<string, string>((menu.productCategories ?? []).map((c: Json) => [c.id, c.name]));
      const prodById = new Map<string, Json>((menu.products ?? []).map((p: Json) => [p.id, p]));
      console.log(
        `групп: ${groups.length}, позиций: ${items.length}, продуктов: ${(menu.products ?? []).length}, ` +
          `модификаторов: ${(menu.modifiers ?? []).length}, скрытых позиций: ${items.filter((i) => i.isHidden).length}`,
      );
      console.log("Группы:", groups.map((g) => `${g.name}(${(g.items ?? []).length})`).join(", ").slice(0, 400));
      for (const it of items.slice(0, 2)) {
        const p = prodById.get(it.productId) ?? {};
        console.log("\n  Пример позиции:");
        console.log("  productId:", it.productId);
        console.log("  название:", it.name);
        console.log("  группа меню:", it._group, "| категория продукта:", catById.get(p.productCategoryId) ?? "—");
        console.log("  описание:", it.description ? it.description.slice(0, 120) : "—");
        console.log("  скрыта (isHidden):", it.isHidden, "| тип:", p.type ?? "—", "| sku:", p.sku ?? "—");
        console.log(
          "  размеры/цены:",
          (it.sizePrices ?? []).map((s: Json) => ({
            size: s.sizeName ?? "—",
            price: s.price,
            weight: s.weight ?? null,
            unit: s.measureUnitType ?? p.measureUnit ?? null,
            hidden: s.isHidden,
            photo: s.buttonImageUrl ? "есть" : "нет",
          })),
        );
        console.log(
          "  модификаторы:",
          (it.modifierGroups ?? []).map((g: Json) => `${g.name}(${(g.items ?? []).length})`),
        );
        console.log("  allergenGroupIds:", (it.allergenGroupIds ?? []).length, "| labels:", it.labels ?? [], "| sortOrder:", it.sortOrder ?? "—");
      }
    } catch (e) {
      console.log("Не удалось получить меню:", (e as Error).message);
    }
  }

  // 5. Стоп-лист (только чтение)
  hr("5. Стоп-лист");
  try {
    const sl = await call("/api/1/stop_lists", { organizationIds: [org.id], returnSize: true });
    const all = (sl.terminalGroupStopLists ?? []).flatMap((o: Json) => (o.items ?? []).flatMap((t: Json) => t.items ?? []));
    console.log("позиций в стоп-листе:", all.length);
    if (all[0]) console.log("поля элемента:", Object.keys(all[0]).join(", "));
    for (const s of all.slice(0, 2)) console.log("  пример:", { productId: s.productId, balance: s.balance, sizeId: s.sizeId ?? null });
  } catch (e) {
    console.log("Не удалось получить стоп-лист:", (e as Error).message);
  }

  // 6. Вебхуки (только чтение; токен вебхука не печатается)
  hr("6. Настройки вебхуков");
  try {
    const wh = await call("/api/1/webhooks/settings", { organizationId: org.id });
    console.log("webhook URI задан:", Boolean(wh.webHooksUri));
    console.log("включённые фильтры:", Object.keys(wh.webHooksFilter ?? {}).join(", ") || "—");
  } catch (e) {
    console.log("Не удалось прочитать:", (e as Error).message);
  }
}

main().catch((e) => {
  console.error("Ошибка:", (e as Error).message);
  process.exit(1);
});
