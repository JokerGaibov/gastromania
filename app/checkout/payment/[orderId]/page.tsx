import type { Metadata } from "next";
import { NO_INDEX } from "@/lib/seo";
import Footer from "../../../components/Footer";
import PublicHeader from "../../../components/PublicHeader";
import { getPublicNavState } from "@/lib/auth/publicNav";
import { getPayments, paymentsConfig, getPaymentStore } from "@/lib/payments/runtime";
import { requireOrderAccess } from "@/lib/payments/next-access";
import { publicState, refreshOrderPayment } from "@/lib/payments/service";
import type { PublicPaymentState } from "@/lib/payments/types";
import PaymentPanel from "./PaymentPanel";

export const metadata: Metadata = {
  title: "Оплата заказа — Gastromania",
  robots: NO_INDEX,
};
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { orderId } = await params;
  const { result } = await searchParams;
  const nav = await getPublicNavState();

  let state: PublicPaymentState = { kind: "unavailable", reason: "Оплата заказа недоступна." };
  let orderNumber: number | null = null;
  let methods: ("sbp" | "sberpay" | "card")[] = [];
  let isMock = false;

  if (UUID.test(orderId)) {
    try {
      const cfg = paymentsConfig();
      if (cfg.provider !== "off") {
        methods = cfg.methods;
        isMock = cfg.provider === "mock";
        // Сначала доступ: UUID из адреса не даёт права видеть и оплачивать заказ.
        const owned = await requireOrderAccess(orderId);
        if (!owned) {
          state = { kind: "unavailable", reason: "Заказ не найден или у вас нет к нему доступа. Войдите в аккаунт, с которого оформляли заказ." };
        } else {
          const deps = getPayments();
          // Вернулись со страницы банка — спрашиваем у банка итог, а не верим адресу возврата.
          if (deps && result) await refreshOrderPayment(deps, orderId);
          orderNumber = owned.order_number;
          state = await publicState(getPaymentStore(), orderId);
        }
      }
    } catch (e) {
      console.error("payment page failed:", e instanceof Error ? e.message : e);
      state = { kind: "unavailable", reason: "Онлайн-оплата временно недоступна." };
    }
  }

  return (
    <>
      <main className="bg-[#F5F0E8] min-h-dvh">
        <PublicHeader {...nav} />
        <section className="max-w-xl mx-auto px-5 pt-32 pb-24">
          <PaymentPanel orderId={orderId} orderNumber={orderNumber} state={state} methods={methods} returned={result ?? null} isMock={isMock} />
        </section>
      </main>
      <Footer />
    </>
  );
}
