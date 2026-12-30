// Клиент iikoCloud API. ТОЛЬКО чтение: меню, стоп-лист, организации.
// Методов изменения меню, создания заказов и оплаты здесь нет и не будет
// (см. ТЗ интеграции). Модуль серверный: секреты берутся из process.env и
// не должны попадать в клиентский бандл, поэтому его импортируют только
// серверные файлы (route handler, server actions, scripts).
//
// Секреты (IIKO_API_KEY, IIKO_APP_ID, IIKO_CLIENT_SECRET) и access token
// никогда не попадают ни в текст ошибок, ни в логи.

import type { RawExternalMenu, RawStopListResponse } from "./normalize.ts";

const BASE_URL = process.env.IIKO_API_BASE_URL?.replace(/\/$/, "") || "https://api-ru.iiko.services";
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
// Токен iiko живёт около часа; обновляем с запасом.
const TOKEN_TTL_MS = 50 * 60 * 1000;

export class IikoError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  constructor(message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "IikoError";
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
  }
}

export class IikoConfigError extends IikoError {
  constructor(missing: string[]) {
    super(`Не заданы переменные окружения iiko: ${missing.join(", ")}`);
    this.name = "IikoConfigError";
  }
}

type Credentials = { apiKey: string; appId: string; clientSecret: string };

function readCredentials(): Credentials {
  const apiKey = process.env.IIKO_API_KEY;
  const appId = process.env.IIKO_APP_ID;
  const clientSecret = process.env.IIKO_CLIENT_SECRET;
  const missing = [
    !apiKey && "IIKO_API_KEY",
    !appId && "IIKO_APP_ID",
    !clientSecret && "IIKO_CLIENT_SECRET",
  ].filter(Boolean) as string[];
  if (missing.length) throw new IikoConfigError(missing);
  return { apiKey: apiKey!, appId: appId!, clientSecret: clientSecret! };
}

// Токен кешируется в памяти инстанса. На serverless это значит «пока жив
// инстанс»: лишний запрос токена на холодном старте — приемлемая цена за
// отсутствие хранилища секретов.
let tokenCache: { token: string; expiresAt: number } | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type JsonRecord = Record<string, unknown>;

async function rawPost(path: string, body: JsonRecord, token?: string): Promise<{ status: number; data: JsonRecord }> {
  let res: Response;
  try {
    res = await fetch(BASE_URL + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new IikoError(`iiko ${path}: ${timeout ? "превышено время ожидания" : "сеть недоступна"}`, {
      retryable: true,
    });
  }

  const text = await res.text();
  let data: JsonRecord = {};
  try {
    data = text ? (JSON.parse(text) as JsonRecord) : {};
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

function describeFailure(path: string, status: number, data: JsonRecord): IikoError {
  // Берём только поля с описанием ошибки от iiko. Тело запроса (где лежит
  // ключ) и заголовки сюда не попадают.
  const code = typeof data.error === "string" ? data.error : "";
  const description = typeof data.errorDescription === "string" ? data.errorDescription.slice(0, 200) : "";
  const retryable = status === 429 || status >= 500;
  return new IikoError(`iiko ${path}: HTTP ${status} ${code} ${description}`.trim(), { status, retryable });
}

async function authenticate(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;

  const { apiKey, appId, clientSecret } = readCredentials();
  const { status, data } = await rawPost("/api/v2/access_token", { apiKey, appId, clientSecret });
  if (status !== 200 || typeof data.token !== "string" || !data.token) {
    throw describeFailure("/api/v2/access_token", status, data);
  }
  tokenCache = { token: data.token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return data.token;
}

async function call<T>(path: string, body: JsonRecord): Promise<T> {
  let lastError: IikoError | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const token = await authenticate();
      const { status, data } = await rawPost(path, body, token);

      if (status === 401) {
        // Токен отозван или истёк раньше срока: сбрасываем кеш и пробуем заново.
        tokenCache = null;
        lastError = describeFailure(path, status, data);
        lastError = new IikoError(lastError.message, { status, retryable: true });
      } else if (status < 200 || status >= 300) {
        throw describeFailure(path, status, data);
      } else {
        return data as T;
      }
    } catch (e) {
      if (!(e instanceof IikoError)) throw e;
      lastError = e;
      if (!e.retryable) throw e;
    }

    if (attempt < MAX_ATTEMPTS) await sleep(1000 * attempt * attempt);
  }

  throw lastError ?? new IikoError(`iiko ${path}: неизвестная ошибка`);
}

// ---- Публичные методы (только чтение) ---------------------------------------

type Organization = { id: string; name: string };
type ExternalMenuRef = { id: string | number; name: string };

export type IikoContext = {
  organizationId: string;
  organizationName: string | null;
  externalMenuId: string;
  externalMenuName: string | null;
  priceCategoryId: string | null;
};

// Организация и внешнее меню определяются так: явные IIKO_ORGANIZATION_ID /
// IIKO_EXTERNAL_MENU_ID, иначе автоопределение. Число меню и позиций нигде
// не зашито: всё берётся из ответа iiko при каждом запуске.
let contextCache: { value: IikoContext; expiresAt: number } | null = null;

export async function resolveContext(): Promise<IikoContext> {
  if (contextCache && contextCache.expiresAt > Date.now()) return contextCache.value;

  let organizationId = process.env.IIKO_ORGANIZATION_ID?.trim() || "";
  let organizationName: string | null = null;
  if (!organizationId) {
    const res = await call<{ organizations?: Organization[] }>("/api/1/organizations", {});
    const orgs = res.organizations ?? [];
    if (orgs.length === 0) throw new IikoError("iiko: для этого ключа нет доступных организаций");
    if (orgs.length > 1) {
      throw new IikoError(
        `iiko: организаций несколько (${orgs.map((o) => o.name).join(", ")}). Задайте IIKO_ORGANIZATION_ID`
      );
    }
    organizationId = orgs[0].id;
    organizationName = orgs[0].name;
  }

  let externalMenuId = process.env.IIKO_EXTERNAL_MENU_ID?.trim() || "";
  let externalMenuName: string | null = null;
  if (!externalMenuId) {
    const res = await call<{ externalMenus?: ExternalMenuRef[] }>("/api/2/menu", {});
    const menus = res.externalMenus ?? [];
    const byName = menus.find((m) => m.name?.trim().toLowerCase() === "доставка");
    const chosen = byName ?? (menus.length === 1 ? menus[0] : undefined);
    if (!chosen) {
      throw new IikoError(
        menus.length === 0
          ? "iiko: внешних меню нет. Включите «Внешнее меню» в интеграции iikoWeb"
          : `iiko: внешних меню несколько (${menus.map((m) => m.name).join(", ")}). Задайте IIKO_EXTERNAL_MENU_ID`
      );
    }
    externalMenuId = String(chosen.id);
    externalMenuName = chosen.name ?? null;
  }

  const value: IikoContext = {
    organizationId,
    organizationName,
    externalMenuId,
    externalMenuName,
    priceCategoryId: process.env.IIKO_PRICE_CATEGORY_ID?.trim() || null,
  };
  contextCache = { value, expiresAt: Date.now() + 30 * 60 * 1000 };
  return value;
}

export async function fetchExternalMenu(ctx: IikoContext): Promise<RawExternalMenu> {
  return call<RawExternalMenu>("/api/menu/v3/by_id", {
    externalMenuId: ctx.externalMenuId,
    organizationId: ctx.organizationId,
    ...(ctx.priceCategoryId ? { priceCategoryId: ctx.priceCategoryId } : {}),
  });
}

export async function fetchStopList(ctx: IikoContext): Promise<RawStopListResponse> {
  return call<RawStopListResponse>("/api/1/stop_lists", {
    organizationIds: [ctx.organizationId],
    returnSize: true,
  });
}
