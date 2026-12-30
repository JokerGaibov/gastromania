// Сборка платёжного модуля для приложения: конфигурация из env, провайдер,
// хранилище поверх service_role-клиента Supabase. Только сервер.
// При переносе на Yandex Cloud меняется лишь createRpc() (другой доступ к Postgres).

import { createAdminClient } from "@/lib/supabase/admin";
import { loadPaymentsConfig, type PaymentsConfig } from "./config";
import { MockProvider } from "./mock/provider";
import { SberbankProvider } from "./sberbank/provider";
import type { Deps } from "./service";
import { PaymentStore, type Rpc } from "./store";
import type { PaymentProvider } from "./types";

function createRpc(): Rpc {
  const supabase = createAdminClient();
  return async (fn, args) => {
    const { data, error } = await supabase.rpc(fn as never, args as never);
    if (error) throw new Error(error.message);
    return data;
  };
}

// Mock держим один на процесс, чтобы регистрация и проверка статуса видели одно состояние.
let mockSingleton: MockProvider | null = null;

export function paymentsConfig(): PaymentsConfig {
  return loadPaymentsConfig(process.env);
}

/** null — платежи выключены (PAYMENTS_PROVIDER не задан). Ошибка конфигурации пробрасывается. */
export function getPayments(): Deps | null {
  const config = paymentsConfig();
  if (config.provider === "off") return null;
  let provider: PaymentProvider;
  if (config.provider === "mock") {
    provider = mockSingleton ??= new MockProvider();
  } else {
    provider = new SberbankProvider(config);
  }
  return { store: new PaymentStore(createRpc()), provider, config };
}

export function getPaymentStore(): PaymentStore {
  return new PaymentStore(createRpc());
}
