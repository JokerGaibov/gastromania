import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { canAccessAdminPanel } from "@/lib/auth/roles";

export const metadata: Metadata = {
  title: "Новое блюдо — Gastromania",
};

export default async function NewMenuItemPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/menu/new");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!canAccessAdminPanel(profile?.role)) redirect("/admin");

  // Меню ведётся в iiko: новые блюда создаются там и приходят на сайт при
  // синхронизации. Ручное создание на сайте отключено, чтобы не плодить
  // вторую, расходящуюся копию меню. Сама форма и действие сохранены для
  // прежних блюд, но входа в неё из админки больше нет.
  redirect("/admin/menu");
}
