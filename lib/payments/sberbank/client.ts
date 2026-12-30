// Тонкий HTTP-клиент платёжного шлюза Сбербанка (интернет-эквайринг).
// Спецификация: https://ecomtest.sberbank.ru/doc/ (OpenAPI /yaml/ecom.yaml).
//   • тестовый контур https://ecomtest.sberbank.ru, боевой https://epay.sberbank.ru;
//   • методы — POST с телом JSON (UTF-8), путь /ecomm/gw/partner/api/v1/<метод>.do;
//   • авторизация партнёра: userName и password в теле запроса;
//   • параметр со значением null передавать нельзя — его нужно исключать из тела
//     (поэтому пустые значения здесь вырезаются);
//   • шлюз использует сертификаты НУЦ Минцифры: на сервере должен быть
//     установлен корневой сертификат (NODE_EXTRA_CA_CERTS=/путь/к/russian_trusted_root_ca.pem).
//
// Логин и пароль не попадают ни в логи, ни в тексты ошибок.

import { ProviderError } from "../types.ts";

export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export type SberbankClientOptions = {
  baseUrl: string;
  userName: string;
  password: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

const API_PREFIX = "/ecomm/gw/partner/api/v1";

/** Убирает null/undefined, пустые объекты не трогает. Рекурсивно. */
export function stripEmpty(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripEmpty);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      out[k] = stripEmpty(v);
    }
    return out;
  }
  return value;
}

export class SberbankClient {
  private baseUrl: string;
  private userName: string;
  private password: string;
  private fetchImpl: FetchLike;
  private timeoutMs: number;

  constructor(opts: SberbankClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.userName = opts.userName;
    this.password = opts.password;
    this.fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
    this.timeoutMs = opts.timeoutMs ?? 20_000;
  }

  /** Вызов метода шлюза. Возвращает тело ответа при errorCode 0, иначе бросает ProviderError. */
  async call(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const body = JSON.stringify(stripEmpty({ userName: this.userName, password: this.password, ...params }));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${API_PREFIX}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body,
        signal: controller.signal,
      });
    } catch (err) {
      // Сетевой сбой/таймаут: исход неизвестен, повторять безопасно только для чтения.
      const aborted = err instanceof Error && err.name === "AbortError";
      throw new ProviderError(aborted ? "Банк не ответил вовремя" : "Не удалось связаться с банком", "network", true);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      throw new ProviderError(`Банк вернул HTTP ${res.status}`, `http_${res.status}`, retryable);
    }
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new ProviderError("Банк вернул ответ в неожиданном формате", "bad_response", true);
    }

    const code = data.errorCode === undefined ? "0" : String(data.errorCode);
    if (code !== "0") {
      const message = typeof data.errorMessage === "string" ? data.errorMessage : "Ошибка платёжного шлюза";
      // 2 — «Временная недоступность. Требуется повторная отправка запроса позже».
      throw new ProviderError(message, `gw_${code}`, code === "2");
    }
    return data;
  }
}
