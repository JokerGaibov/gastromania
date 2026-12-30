// «Сухой прогон» синхронизации iiko. ТОЛЬКО чтение из iiko, НИЧЕГО не пишет
// ни в iiko, ни в Supabase. Показывает, что именно ушло бы в базу при
// синхронизации, и проверяет качество данных.
//
// Запуск:  node --env-file=.env.local scripts/iiko-dry-run.ts
// С файлом для локального просмотра /menu без базы (только dev):
//          node --env-file=.env.local scripts/iiko-dry-run.ts --fixture /путь/menu-fixture.json
//
// Ключи и токены не печатаются.

import fs from "node:fs";
import { fetchExternalMenu, fetchStopList, resolveContext } from "../lib/iiko/client.ts";
import { normalizeMenu, normalizeStopList } from "../lib/iiko/normalize.ts";

const fixtureIndex = process.argv.indexOf("--fixture");
const fixturePath = fixtureIndex > -1 ? process.argv[fixtureIndex + 1] : null;

async function main() {
  const ctx = await resolveContext();
  console.log(`Организация: ${ctx.organizationName ?? ctx.organizationId}`);
  console.log(`Внешнее меню: ${ctx.externalMenuName ?? "—"} (id ${ctx.externalMenuId})`);

  const menu = normalizeMenu(await fetchExternalMenu(ctx));
  const stop = normalizeStopList(await fetchStopList(ctx));

  const visible = menu.items.filter((i) => i.in_menu);
  const count = (f: (i: (typeof menu.items)[number]) => boolean) => menu.items.filter(f).length;
  console.log(`\nКатегорий: ${menu.categories.length} → ${menu.categories.map((c) => c.name).join(", ")}`);
  console.log(`Позиций к записи: ${menu.items.length} (видимых ${visible.length}, скрытых ${menu.items.length - visible.length})`);
  console.log(`Позиций в нескольких группах: ${count((i) => i.groups.length > 1)}`);
  console.log(`С фото: ${count((i) => !!i.image_url)} | с описанием: ${count((i) => !!i.description)} | с весом: ${count((i) => i.weight !== null)}`);
  console.log(`Единицы измерения: ${JSON.stringify([...new Set(menu.items.map((i) => i.measure_unit))])}`);
  console.log(`С модификаторами: ${count((i) => i.modifiers.length > 0)}`);
  console.log(`Дубли ключа: ${menu.items.length - new Set(menu.items.map((i) => i.iiko_key)).size}`);
  console.log(`В стоп-листе (остаток ≤ 0): ${stop.filter((s) => s.balance <= 0).length}, с ограниченным остатком: ${stop.filter((s) => s.balance > 0).length}`);
  if (menu.warnings.length) console.log(`\nПредупреждения:\n - ${menu.warnings.join("\n - ")}`);

  if (fixturePath) {
    // Формат совпадает с ответом get_public_menu(): страница /menu в dev
    // может прочитать этот файл вместо базы (MENU_FIXTURE_PATH).
    const stopped = new Set(stop.filter((s) => s.balance <= 0).map((s) => s.product_id));
    const byGroup = new Map<string, { id: string; name: string; items: unknown[] }>();
    for (const c of menu.categories) byGroup.set(c.iiko_group_id, { id: c.iiko_group_id, name: c.name, items: [] });
    for (const item of menu.items) {
      if (!item.in_menu) continue;
      for (const g of [...item.groups].sort((a, b) => a.sort_order - b.sort_order)) {
        byGroup.get(g.iiko_group_id)?.items.push({
          id: item.iiko_key,
          name: item.name,
          description: item.description,
          price: item.price,
          image_url: item.image_url,
          weight: item.weight,
          measure_unit: item.measure_unit,
          available: !stopped.has(item.product_id),
          available_for_delivery: true,
        });
      }
    }
    const out = { synced_at: new Date().toISOString(), categories: [...byGroup.values()].filter((c) => c.items.length > 0) };
    fs.writeFileSync(fixturePath, JSON.stringify(out));
    console.log(`\nФайл для предпросмотра записан: ${fixturePath}`);
  }
}

main().catch((e) => {
  console.error("Ошибка:", (e as Error).message);
  process.exit(1);
});
