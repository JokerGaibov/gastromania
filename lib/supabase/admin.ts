import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

// Клиент с правами service_role. Обходит RLS, поэтому:
//  - используется ТОЛЬКО на сервере (route handler синхронизации iiko);
//  - ключ лежит в SUPABASE_SERVICE_ROLE_KEY, без префикса NEXT_PUBLIC_, и
//    поэтому не попадает в клиентский бандл;
//  - этот модуль нельзя импортировать из клиентских компонентов.
// Клиентам сайта, как и раньше, достаточно anon-ключа и RLS.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Не задан SUPABASE_SERVICE_ROLE_KEY: синхронизация меню iiko не может записывать в базу");
  }
  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
