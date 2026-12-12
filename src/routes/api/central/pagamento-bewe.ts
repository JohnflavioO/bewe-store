import { createFileRoute } from "@tanstack/react-router";
import { reply, requestUser } from "@/server/billing/context";
import { CredentialsKeyMissingError } from "@/server/payments/credentials";
import { migrateBeweInfinitePay } from "@/server/payments/migrateLegacy";

/**
 * Transição do pagamento por loja (PR 1): migra a conta InfinitePay antiga da Bewê para a
 * conexão da loja Bewê. Só o super admin da plataforma. Idempotente; pode ser chamada de novo.
 * A resposta só traz a situação e o final mascarado; nunca a credencial.
 */
export const Route = createFileRoute("/api/central/pagamento-bewe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await requestUser(request);
        if ("error" in ctx) return ctx.error;
        const { data: isAdmin, error } = await ctx.user.rpc("is_platform_admin");
        if (error || isAdmin !== true)
          return reply({ error: "Acesso restrito ao administrador da plataforma." }, 403);
        try {
          return reply(await migrateBeweInfinitePay(ctx.admin, ctx.auth.id));
        } catch (e) {
          if (e instanceof CredentialsKeyMissingError)
            return reply(
              { error: "Cadastre a PAYMENT_CREDENTIALS_KEY na Vercel e faça um novo deploy." },
              503,
            );
          return reply({ error: "Não foi possível migrar. Nada foi alterado." }, 500);
        }
      },
    },
  },
});
