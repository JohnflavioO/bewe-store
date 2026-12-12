import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { handleStoneWebhook } from "@/server/payments/pagarmeWebhook";

/** Aviso da Stone/Pagar.me de uma conexão de loja. Cada conexão tem o próprio endereço. */
export const Route = createFileRoute("/api/public/pagarme/$connection/$token")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
        const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
        if (!url || !serviceKey) return new Response("Indisponível", { status: 503 });
        const body = await request.json().catch(() => null);
        const db = createClient(url, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const result = await handleStoneWebhook(db, {
          connectionId: params.connection,
          token: params.token,
          body,
        });
        return new Response(result.outcome, { status: result.http });
      },
    },
  },
});
