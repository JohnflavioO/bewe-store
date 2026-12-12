import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { paymentPlatformEnv } from "@/server/payments/infinitepay-config";
import { mercadoPagoApp } from "@/server/payments/mercadopago";
import { handleMpWebhook } from "@/server/payments/mercadopagoStore";

/** Aviso do Mercado Pago de uma conexão de loja. Cada conexão tem o próprio endereço. */
export const Route = createFileRoute("/api/public/mercadopago/$connection")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const platform = paymentPlatformEnv();
        const app = mercadoPagoApp();
        if (!platform || !app) return new Response("Indisponível", { status: 503 });
        const body = await request.json().catch(() => null);
        const db = createClient(platform.supabaseUrl, platform.serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const result = await handleMpWebhook(
          db,
          {
            connectionId: params.connection,
            body,
            url: new URL(request.url),
            signature: request.headers.get("x-signature"),
            requestId: request.headers.get("x-request-id"),
          },
          app,
        );
        return new Response(result.outcome, { status: result.http });
      },
    },
  },
});
