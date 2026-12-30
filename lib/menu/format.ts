// Форматирование данных меню для интерфейса.

export function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽`;
}

// Единицы, про которые из самой единицы понятно, что это масса или объём.
// Остальное (порция, штука…) граммами НЕ является.
const MASS_VOLUME_UNITS: Record<string, string> = {
  г: "г",
  гр: "г",
  грамм: "г",
  граммы: "г",
  кг: "кг",
  мл: "мл",
  л: "л",
};

// Подпись «порция/вес» для карточки.
//
// ВАЖНО: iiko отдаёт число weight, а единицу измерения — у продукта
// («порц», «шт»). Для текущего меню Gastromania у ВСЕХ позиций единица —
// «порц» или «шт», то есть из данных не следует, что weight — граммы.
// Ничего не выдумываем: вес показывается, только если единица явно
// массовая или объёмная. Если владелец подтвердит, что weight в iiko —
// это граммы порции, достаточно добавить «порц» и «шт» в таблицу выше или
// сменить единицу в iiko.
export function portionLabel(weight: number | null | undefined, unit: string | null | undefined): string | null {
  if (!weight || weight <= 0) return null;
  const mapped = MASS_VOLUME_UNITS[(unit ?? "").trim().toLowerCase()];
  if (!mapped) return null;
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(weight)} ${mapped}`;
}

// Для поиска: без регистра, ё = е, лишние пробелы схлопнуты.
export function normalizeSearch(text: string): string {
  return text.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();
}

// «ГОРЯЧИЕ БЛЮДА» → «Горячие блюда». Названия групп в iiko набраны
// заглавными, на сайте они выглядят кричащими. Меняем только регистр,
// слова не трогаем.
export function prettyCategoryName(name: string): string {
  const lower = name.trim().toLocaleLowerCase("ru-RU");
  return lower.charAt(0).toLocaleUpperCase("ru-RU") + lower.slice(1);
}
