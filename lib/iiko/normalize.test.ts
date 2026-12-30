// Тесты нормализации iiko. Запуск: node --test lib/iiko/normalize.test.ts
// Данные синтетические, сеть не используется.

import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeMenu, normalizeStopList, type RawExternalMenu } from "./normalize.ts";

const size = (price: number, extra: Record<string, unknown> = {}) => ({
  sizeName: "",
  isDefault: true,
  price,
  weight: 200,
  buttonImageUrl: "https://abc.selstorage.ru/img/1.JPEG",
  menuItemSizeId: "ms-1",
  sku: "00100",
  ...extra,
});

const base = (): RawExternalMenu => ({
  products: [
    { id: "p1", measureUnit: "порц" },
    { id: "p2", measureUnit: "шт" },
    { id: "p3", measureUnit: "порц" },
  ],
  itemsGroups: [
    { id: "g1", name: "ГОРЯЧИЕ БЛЮДА", items: [{ productId: "p1", name: " Борщ ", description: " Свёкла ", sizePrices: [size(300)] }, { productId: "p3", name: "Картофель", description: "x", sizePrices: [size(250)] }] },
    { id: "g2", name: "МАНГАЛ", items: [{ productId: "p2", name: "Шашлык", sizePrices: [size(700)] }, { productId: "p3", name: "Картофель", description: "x", sizePrices: [size(250)] }] },
  ],
});

test("одно блюдо в двух группах — одна карточка, две связи", () => {
  const r = normalizeMenu(base());
  assert.equal(r.items.length, 3);
  const p3 = r.items.find((i) => i.product_id === "p3")!;
  assert.deepEqual(p3.groups.map((g) => g.iiko_group_id), ["g1", "g2"]);
  assert.equal(r.items.filter((i) => i.product_id === "p3").length, 1);
});

test("категории идут в порядке iiko, порядок блюд сквозной и стабильный", () => {
  const r = normalizeMenu(base());
  assert.deepEqual(r.categories.map((c) => [c.name, c.sort_order]), [["ГОРЯЧИЕ БЛЮДА", 0], ["МАНГАЛ", 1]]);
  assert.deepEqual(r.items.map((i) => i.sort_order), [0, 1, 2]);
  assert.deepEqual(normalizeMenu(base()), r, "повторный прогон даёт тот же результат (идемпотентность)");
});

test("текст чистится, пустое описание = null, единицы берутся у продукта", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].description = "   ";
  const r = normalizeMenu(raw);
  const borsch = r.items.find((i) => i.product_id === "p1")!;
  assert.equal(borsch.name, "Борщ");
  assert.equal(borsch.description, null);
  assert.equal(borsch.measure_unit, "порц");
  assert.equal(r.items.find((i) => i.product_id === "p2")!.measure_unit, "шт");
});

test("граммы не придумываются: вес и единица хранятся как есть", () => {
  const r = normalizeMenu(base());
  const i = r.items[0];
  assert.equal(i.weight, 200);
  assert.equal(i.measure_unit, "порц");
});

test("нет веса / нет фото — null, а не выдуманное значение", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].sizePrices = [size(300, { weight: null, buttonImageUrl: null })];
  const i = normalizeMenu(raw).items.find((x) => x.product_id === "p1")!;
  assert.equal(i.weight, null);
  assert.equal(i.image_url, null);
});

test("не-https и мусорные ссылки на фото отбрасываются", () => {
  for (const bad of ["http://x.ru/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "не ссылка"]) {
    const raw = base();
    raw.itemsGroups![0].items![0].sizePrices = [size(300, { buttonImageUrl: bad })];
    assert.equal(normalizeMenu(raw).items.find((x) => x.product_id === "p1")!.image_url, null, bad);
  }
});

test("позиция без цены скрывается и попадает в предупреждения", () => {
  for (const price of [0, null, -5]) {
    const raw = base();
    raw.itemsGroups![0].items![0].sizePrices = [size(price as number)];
    const r = normalizeMenu(raw);
    assert.equal(r.items.find((x) => x.product_id === "p1")!.in_menu, false);
    assert.ok(r.warnings.some((w) => w.includes("Борщ")));
  }
});

test("скрытая в iiko позиция остаётся в данных, но in_menu=false", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].isHidden = true;
  assert.equal(normalizeMenu(raw).items.find((x) => x.product_id === "p1")!.in_menu, false);
});

test("скрытая группа не создаёт категорию", () => {
  const raw = base();
  raw.itemsGroups![1].isHidden = true;
  const r = normalizeMenu(raw);
  assert.deepEqual(r.categories.map((c) => c.iiko_group_id), ["g1"]);
});

test("несколько размеров — отдельные карточки с ключом productId:размер", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].sizePrices = [size(300, { sizeId: "s-small", sizeName: "Малая" }), size(450, { sizeId: "s-big", sizeName: "Большая" })];
  const r = normalizeMenu(raw);
  const keys = r.items.filter((i) => i.product_id === "p1").map((i) => i.iiko_key);
  assert.deepEqual(keys, ["p1:s-small", "p1:s-big"]);
  assert.equal(r.items.find((i) => i.iiko_key === "p1:s-big")!.name, "Борщ · Большая");
});

test("одноразмерная позиция: ключ = productId, без размера", () => {
  const i = normalizeMenu(base()).items.find((x) => x.product_id === "p1")!;
  assert.equal(i.iiko_key, "p1");
  assert.equal(i.size_id, null);
});

test("скрытые размеры не попадают, а позиция без размеров пропускается", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].sizePrices = [size(300, { isHidden: true })];
  const r = normalizeMenu(raw);
  assert.equal(r.items.some((i) => i.product_id === "p1"), false);
  assert.ok(r.warnings.length > 0);
});

test("позиции без productId или названия пропускаются с предупреждением", () => {
  const raw = base();
  raw.itemsGroups![0].items!.push({ name: "Без id", sizePrices: [size(1)] }, { productId: "px", name: " ", sizePrices: [size(1)] });
  const r = normalizeMenu(raw);
  assert.equal(r.items.length, 3);
  assert.equal(r.warnings.length, 2);
});

test("нераспознанный формат меню — ошибка, а не пустая синхронизация", () => {
  assert.throws(() => normalizeMenu({} as RawExternalMenu), /itemsGroups/);
  assert.throws(() => normalizeMenu({ itemsGroups: null }), /itemsGroups/);
});

test("модификаторы сохраняются как есть, их отсутствие — пустой массив", () => {
  const raw = base();
  raw.itemsGroups![0].items![0].modifierGroups = [{ name: "Соус" }];
  const r = normalizeMenu(raw);
  assert.deepEqual(r.items.find((i) => i.product_id === "p1")!.modifiers, [{ name: "Соус" }]);
  assert.deepEqual(r.items.find((i) => i.product_id === "p2")!.modifiers, []);
});

test("стоп-лист: остаток <= 0, несколько терминалов — берётся наименьший", () => {
  const r = normalizeStopList({
    terminalGroupStopLists: [
      { items: [{ items: [{ productId: "p1", balance: 0 }, { productId: "p2", balance: 5 }] }, { items: [{ productId: "p2", balance: 0 }] }] },
    ],
  });
  assert.deepEqual(r.find((x) => x.product_id === "p1"), { product_id: "p1", size_id: null, balance: 0 });
  assert.equal(r.find((x) => x.product_id === "p2")!.balance, 0);
});

test("пустой стоп-лист — валидный результат, а отсутствие поля — ошибка", () => {
  assert.deepEqual(normalizeStopList({ terminalGroupStopLists: [] }), []);
  assert.throws(() => normalizeStopList({}), /terminalGroupStopLists/);
  assert.throws(() => normalizeStopList({ terminalGroupStopLists: null }), /terminalGroupStopLists/);
});
