// Сколько пикселей сверху занято закреплёнными панелями: общая шапка сайта
// (<header>) и, на /menu и /delivery, панель категорий
// ([data-sticky-categories]). Нужна, чтобы переходы по якорям и подсветка
// текущей категории не прятали заголовок раздела под панелями. Высоту
// читаем из DOM, а не держим числом: на мобильном панель категорий выше
// (поиск встаёт под чипы) и меняет высоту при смене ширины экрана.
const GAP = 16;

export function getStickyOffset(): number {
  if (typeof document === "undefined") return 96;
  const header = document.querySelector("header");
  const bar = document.querySelector<HTMLElement>("[data-sticky-categories]");
  const headerH = header ? header.getBoundingClientRect().height : 0;
  const barH = bar ? bar.getBoundingClientRect().height : 0;
  return Math.ceil(headerH + barH + GAP);
}
