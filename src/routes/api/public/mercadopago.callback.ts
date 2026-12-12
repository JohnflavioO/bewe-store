import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { paymentPlatformEnv } from "@/server/payments/infinitepay-config";
import { mercadoPagoApp } from "@/server/payments/mercadopago";
import { completeMpOAuth } from "@/server/payments/mercadopagoStore";

/** Volta do Mercado Pago depois que o lojista autorizou a Shopconect na conta dele. */
export const Route = createFileRoute("/api/public/mercadopago/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const platform = paymentPlatformEnv();
        const app = mercadoPagoApp();
        const back = (status: string) =>
          Response.redirect(
            `${platform?.appBaseUrl ?? ""}/admin/meios-de-pagamento?mercadopago=${status}`,
            303,
          );
        if (!platform || !app) return new Response("Mercado Pago indisponível", { status: 503 });
        const url = new URL(request.url);
        const db = createClient(platform.supabaseUrl, platform.serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        try {
          const result = await completeMpOAuth(
            db,
            { code: url.searchParams.get("code"), state: url.searchParams.get("state") },
            app,
            platform.appBaseUrl,
          );
          return back(result.ok ? (result.environment === "test" ? "teste" : "ok") : result.reason);
        } catch {
          return back("exchange_failed");
        }
      },
    },
  },
});
