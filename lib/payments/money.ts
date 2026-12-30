// Деньги без плавающей точки. Шлюз принимает и возвращает суммы в минимальных
// единицах валюты (копейки), в заказе сайта — рубли с копейками. Разбор идёт по
// строке, а не через умножение на 100: 19.99 * 100 даёт 1998.9999999999998.

export function rubToMinor(value: number | string): number {
  const s = typeof value === "number" ? value.toFixed(2) : String(value).trim();
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`Некорректная денежная сумма: ${s}`);
  const [, sign, rub, kop = ""] = m;
  const minor = Number(rub) * 100 + Number(kop.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor)) throw new Error(`Слишком большая сумма: ${s}`);
  return sign ? -minor : minor;
}

export function minorToRub(minor: number): string {
  if (!Number.isInteger(minor)) throw new Error("Сумма в копейках должна быть целой");
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Красивая сумма для интерфейса: «1 234,50 ₽» / «1 234 ₽». */
export function formatRub(minor: number): string {
  const [rub, kop] = minorToRub(minor).split(".");
  const grouped = rub.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return kop === "00" ? `${grouped} ₽` : `${grouped},${kop} ₽`;
}
