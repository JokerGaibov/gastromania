// Настройки платёжного модуля — только из переменных окружения сервера.
// Ни одна из них не начинается с NEXT_PUBLIC_: банковские логины, пароли и
// токены никогда не попадают в клиентский бандл.
//
// Тестовый и боевой контуры разделены: у каждого свои переменные, а выбор
// контура — явный (PAYMENTS_ENV). Боевой контур дополнительно требует
// PAYMENTS_ALLOW_LIVE=yes, чтобы боевые реквизиты не заработали случайно
// (например, при копировании .env на локальную машину).
// Модуль не выдумывает налоговые ставки и реквизиты кассы: если включена
// фискализация, а какой-то параметр не задан — конфигурация считается
// неполной и приём платежей отказывается стартовать.

import type { PaymentMethod } from "./types.ts";
import { PAYMENT_METHOD_ORDER } from "./types.ts";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type FiscalConfig = {
  ffdVersion: "1.05" | "1.2";
  sno: "osn" | "usn_income" | "usn_income_outcome" | "esn" | "patent";
  inn: string;
  companyEmail: string;
  paymentAddress: string;
  taxTypeItems: number;
  taxTypeDelivery: number;
  paymentObjectItems: "commodity" | "service";
  paymentObjectDelivery: "commodity" | "service";
};

type Common = {
  methods: PaymentMethod[];
  siteOrigin: string;
  sessionTimeoutSecs: number;
  callbackToken: string;
  /** Секрет подписи токенов доступа к гостевым заказам. */
  accessSecret: string;
};

export type PaymentsConfig =
  | { provider: "off" }
  | ({ provider: "mock" } & Common)
  | ({
      provider: "sberbank";
      env: "test" | "production";
      baseUrl: string;
      userName: string;
      password: string;
      /** null — фискализация на стороне шлюза выключена (чеки пробивает другая касса). */
      fiscal: FiscalConfig | null;
    } & Common);

type Env = Record<string, string | undefined>;

const DEFAULT_SITE = "https://xn--80aahwshepik3m.xn--80adxhks";
const SNO = ["osn", "usn_income", "usn_income_outcome", "esn", "patent"] as const;

function need(env: Env, names: string[]): Record<string, string> {
  const missing = names.filter((n) => !env[n]?.trim());
  if (missing.length) throw new ConfigError(`Не заданы переменные окружения: ${missing.join(", ")}`);
  return Object.fromEntries(names.map((n) => [n, env[n]!.trim()]));
}

function parseMethods(raw: string | undefined): PaymentMethod[] {
  const list = (raw ?? "sbp,sberpay,card")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const bad = list.filter((m) => !(PAYMENT_METHOD_ORDER as readonly string[]).includes(m));
  if (bad.length) throw new ConfigError(`PAYMENT_METHODS: неизвестные способы: ${bad.join(", ")}`);
  const set = new Set(list as PaymentMethod[]);
  if (set.size === 0) throw new ConfigError("PAYMENT_METHODS: не выбран ни один способ оплаты");
  // Порядок в интерфейсе фиксирован: СБП, SberPay, карта.
  return PAYMENT_METHOD_ORDER.filter((m) => set.has(m));
}

function parseFiscal(env: Env): FiscalConfig | null {
  const mode = (env.PAYMENT_FISCAL_MODE ?? "off").trim().toLowerCase();
  if (mode === "off") return null;
  if (mode !== "sberbank") {
    throw new ConfigError("PAYMENT_FISCAL_MODE: допустимо off (чеки пробивает другая касса) или sberbank");
  }
  const v = need(env, [
    "PAYMENT_FFD_VERSION",
    "PAYMENT_TAX_SYSTEM",
    "PAYMENT_COMPANY_INN",
    "PAYMENT_COMPANY_EMAIL",
    "PAYMENT_PAYMENT_ADDRESS",
    "PAYMENT_TAX_TYPE_ITEMS",
    "PAYMENT_TAX_TYPE_DELIVERY",
    "PAYMENT_OBJECT_ITEMS",
    "PAYMENT_OBJECT_DELIVERY",
  ]);
  if (v.PAYMENT_FFD_VERSION !== "1.05" && v.PAYMENT_FFD_VERSION !== "1.2") {
    throw new ConfigError("PAYMENT_FFD_VERSION: допустимо 1.05 или 1.2");
  }
  if (!(SNO as readonly string[]).includes(v.PAYMENT_TAX_SYSTEM)) {
    throw new ConfigError(`PAYMENT_TAX_SYSTEM: допустимо ${SNO.join(", ")}`);
  }
  if (!/^\d{10}(\d{2})?$/.test(v.PAYMENT_COMPANY_INN)) {
    throw new ConfigError("PAYMENT_COMPANY_INN: ИНН — 10 или 12 цифр");
  }
  const tax = (name: string) => {
    const n = Number(v[name]);
    if (!Number.isInteger(n) || n < 0 || n > 13) throw new ConfigError(`${name}: код типа НДС — целое число 0–13 по справочнику шлюза`);
    return n;
  };
  const obj = (name: string) => {
    if (v[name] !== "commodity" && v[name] !== "service") {
      throw new ConfigError(`${name}: допустимо commodity (товар) или service (услуга)`);
    }
    return v[name] as "commodity" | "service";
  };
  return {
    ffdVersion: v.PAYMENT_FFD_VERSION,
    sno: v.PAYMENT_TAX_SYSTEM as FiscalConfig["sno"],
    inn: v.PAYMENT_COMPANY_INN,
    companyEmail: v.PAYMENT_COMPANY_EMAIL,
    paymentAddress: v.PAYMENT_PAYMENT_ADDRESS,
    taxTypeItems: tax("PAYMENT_TAX_TYPE_ITEMS"),
    taxTypeDelivery: tax("PAYMENT_TAX_TYPE_DELIVERY"),
    paymentObjectItems: obj("PAYMENT_OBJECT_ITEMS"),
    paymentObjectDelivery: obj("PAYMENT_OBJECT_DELIVERY"),
  };
}

/**
 * Обязательные условия боевого режима. Пока хоть одно не выполнено, конфигурация
 * для production не собирается — платежи не принимаются. Налоговые параметры
 * здесь НЕ подставляются: их должен явно задать и подтвердить заказчик.
 */
export function productionReadinessIssues(env: Env): string[] {
  const issues: string[] = [];
  const fiscalMode = (env.PAYMENT_FISCAL_MODE ?? "").trim().toLowerCase();
  if (fiscalMode !== "off" && fiscalMode !== "sberbank") {
    issues.push("PAYMENT_FISCAL_MODE не задан явно: нужно выбрать, кто пробивает чеки — касса ресторана (off) или касса шлюза (sberbank)");
  }
  if (env.PAYMENT_FISCAL_CONFIRMED !== "yes") {
    issues.push("PAYMENT_FISCAL_CONFIRMED=yes: заказчик письменно подтвердил схему чеков и тестовый чек пробит успешно");
  }
  if (!env.PAYMENT_METHODS?.trim()) {
    issues.push("PAYMENT_METHODS не задан явно: укажите только способы, подключённые у банка");
  }
  if ((env.CRON_SECRET ?? "").length < 32) issues.push("CRON_SECRET отсутствует или короче 32 символов (защита сверки)");
  if (!env.SUPABASE_SERVICE_ROLE_KEY) issues.push("SUPABASE_SERVICE_ROLE_KEY не задан");
  if (!env.NODE_EXTRA_CA_CERTS?.trim()) issues.push("NODE_EXTRA_CA_CERTS не задан: нужен корневой сертификат НУЦ Минцифры для TLS к банку");
  if (env.PAYMENT_SITE_URL && !env.PAYMENT_SITE_URL.startsWith("https://")) {
    issues.push("PAYMENT_SITE_URL должен быть https-адресом");
  }
  return issues;
}

/** Фискальные ограничения: операции, для которых чек пока не реализован, блокируются. */
export function fiscalBlocksOperation(config: { fiscal?: FiscalConfig | null }, op: "refund" | "surcharge"): string | null {
  if (!config.fiscal) return null; // чеки ведёт касса ресторана — возврат/доплату оформляют и там
  return op === "refund"
    ? "Возврат через сайт заблокирован: при фискализации на стороне банка чек возврата ещё не реализован. Оформите возврат в личном кабинете банка/кассе"
    : "Доплата через сайт заблокирована: чек доплаты при фискализации на стороне банка ещё не реализован";
}

export function loadPaymentsConfig(env: Env = process.env): PaymentsConfig {
  const provider = (env.PAYMENTS_PROVIDER ?? "off").trim().toLowerCase();
  if (provider === "off" || provider === "") return { provider: "off" };

  const c = need(env, ["PAYMENT_CALLBACK_TOKEN"]);
  if (c.PAYMENT_CALLBACK_TOKEN.length < 24) {
    throw new ConfigError("PAYMENT_CALLBACK_TOKEN: нужен случайный токен не короче 24 символов");
  }
  const accessSecret = need(env, ["PAYMENT_ACCESS_SECRET"]).PAYMENT_ACCESS_SECRET;
  if (accessSecret.length < 32) throw new ConfigError("PAYMENT_ACCESS_SECRET: нужен случайный секрет не короче 32 символов");
  if (accessSecret === c.PAYMENT_CALLBACK_TOKEN || (env.CRON_SECRET && accessSecret === env.CRON_SECRET)) {
    throw new ConfigError("PAYMENT_ACCESS_SECRET должен отличаться от PAYMENT_CALLBACK_TOKEN и CRON_SECRET");
  }
  if (env.CRON_SECRET && env.CRON_SECRET === c.PAYMENT_CALLBACK_TOKEN) {
    throw new ConfigError("PAYMENT_CALLBACK_TOKEN и CRON_SECRET должны быть разными: токен уведомлений банка попадает в журналы запросов");
  }
  const sessionTimeoutSecs = Number(env.PAYMENT_SESSION_TIMEOUT_SECS ?? 1800);
  // Не меньше 5 минут: у шлюза есть сценарии, где регистрация с меньшим сроком отклоняется.
  if (!Number.isInteger(sessionTimeoutSecs) || sessionTimeoutSecs < 300 || sessionTimeoutSecs > 86400) {
    throw new ConfigError("PAYMENT_SESSION_TIMEOUT_SECS: целое от 300 до 86400");
  }
  let siteOrigin: string;
  try {
    // URL приводит кириллический домен к punycode — именно так его требует шлюз.
    siteOrigin = new URL(env.PAYMENT_SITE_URL?.trim() || DEFAULT_SITE).origin;
  } catch {
    throw new ConfigError("PAYMENT_SITE_URL: некорректный адрес сайта");
  }
  const common: Common = {
    methods: parseMethods(env.PAYMENT_METHODS),
    siteOrigin,
    sessionTimeoutSecs,
    callbackToken: c.PAYMENT_CALLBACK_TOKEN,
    accessSecret,
  };

  if (provider === "mock") {
    if (env.NODE_ENV === "production" && env.PAYMENTS_ALLOW_MOCK_IN_PRODUCTION !== "yes") {
      throw new ConfigError("Тестовый (mock) платёжный провайдер запрещён в production");
    }
    return { provider: "mock", ...common };
  }

  if (provider !== "sberbank") throw new ConfigError("PAYMENTS_PROVIDER: допустимо off, mock или sberbank");

  const mode = (env.PAYMENTS_ENV ?? "").trim().toLowerCase();
  if (mode !== "test" && mode !== "production") {
    throw new ConfigError("PAYMENTS_ENV: нужно явно указать test или production");
  }
  if (mode === "production" && env.PAYMENTS_ALLOW_LIVE !== "yes") {
    throw new ConfigError("Боевой контур банка выключен: для приёма реальных платежей нужно PAYMENTS_ALLOW_LIVE=yes");
  }
  if (mode === "production") {
    const issues = productionReadinessIssues(env);
    if (issues.length) throw new ConfigError(`Боевой режим не готов:\n - ${issues.join("\n - ")}`);
  }
  const prefix = mode === "test" ? "SBER_TEST" : "SBER_PROD";
  const cred = need(env, [`${prefix}_USERNAME`, `${prefix}_PASSWORD`]);
  const defaultBase = mode === "test" ? "https://ecomtest.sberbank.ru" : "https://epay.sberbank.ru";
  let baseUrl: string;
  try {
    baseUrl = new URL(env[`${prefix}_BASE_URL`]?.trim() || defaultBase).origin;
  } catch {
    throw new ConfigError(`${prefix}_BASE_URL: некорректный адрес`);
  }
  return {
    provider: "sberbank",
    env: mode,
    baseUrl,
    userName: cred[`${prefix}_USERNAME`],
    password: cred[`${prefix}_PASSWORD`],
    fiscal: parseFiscal(env),
    ...common,
  };
}

export function isPaymentsEnabled(config: PaymentsConfig): boolean {
  return config.provider !== "off";
}
