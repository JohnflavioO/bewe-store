import { createFileRoute } from "@tanstack/react-router";
import { processEvent } from "@/server/billing/billing";
import { getSecret, serviceClient } from "@/server/billing/context";
import { createPagarmeClient } from "@/server/billing/pagarme";

/** Tempo constante: não revela quantos caracteres do segredo acertaram. */
function same(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Avisos (webhook) da Stone para a cobrança da Shopconect. Público por necessidade;
 * autenticado pelo segredo no endereço (gerado na Central). O estado vem sempre da API.
 */
export const Route = createFileRoute("/api/public/cobranca/$secret")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const db = serviceClient();
        if (!db) return Response.json({ error: "Servidor não configurado." }, { status: 503 });
        const [expected, key] = await Promise.all([
          getSecret(db, "pagarme_webhook_secret"),
          getSecret(db, "pagarme_secret_key"),
        ]);
        if (!expected || !key)
          return Response.json({ error: "Cobrança não configurada." }, { status: 503 });
        if (!params.secret || !same(params.secret, expected))
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        const text = await request.text();
        if (text.length > 200_000)
          return Response.json({ error: "Aviso grande demais." }, { status: 413 });
        let payload: unknown = null;
        try {
          payload = JSON.parse(text);
        } catch {
          return Response.json({ error: "JSON inválido." }, { status: 400 });
        }
        try {
          const outcome = await processEvent(db, createPagarmeClient(key), payload);
          return Response.json(outcome.body, { status: outcome.status });
        } catch (e) {
          console.error("[cobrança] aviso", {
            message: e instanceof Error ? e.message : String(e),
          });
          return Response.json({ error: "Falha ao processar o aviso." }, { status: 500 });
        }
      },
    },
  },
});
