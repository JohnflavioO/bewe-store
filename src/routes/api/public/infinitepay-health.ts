import { createFileRoute } from "@tanstack/react-router";
import { paymentPlatformEnv } from "@/server/payments/infinitepay-config";

/**
 * Saúde do checkout da plataforma (endereço e banco). Não diz nada sobre a conta de nenhuma
 * loja: cada loja tem a própria conexão, conferida na tela "Meios de pagamento".
 */
export const Route = createFileRoute("/api/public/infinitepay-health")({
  server: {
    handlers: {
      GET: async () => {
        const configured = paymentPlatformEnv() !== null;
        return Response.json(
          { provider: "infinitepay", configured },
          { status: configured ? 200 : 503, headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
