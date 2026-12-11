import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlanPayload, syncStore } from "@/server/billing/billing";
import { getSecret, reply, requestUser, setSecret, siteOrigin } from "@/server/billing/context";
import {
  createPagarmeClient,
  isTestKey,
  PagarmeError,
  pagarmeClients,
  toCents,
  validateSecretKey,
} from "@/server/billing/pagarme";

/**
 * Cobrança da Shopconect na Central (só o super admin).
 * GET: situação (chave salva, endereço do aviso, planos publicados). A chave nunca volta.
 * POST {action:"save-key", key}: testa e salva. {action:"remove-key"}. {action:"publish-plans"}.
 */

type PlanRow = {
  id: string;
  name: string;
  description: string;
  price_monthly: number;
  is_active: boolean;
  pagarme_plan_id: string | null;
};

async function platformAdmin(request: Request) {
  const ctx = await requestUser(request);
  if ("error" in ctx) return ctx;
  const { data, error } = await ctx.user.rpc("is_platform_admin");
  if (error || data !== true)
    return { error: reply({ error: "Acesso restrito ao administrador da plataforma." }, 403) };
  return ctx;
}

const randomSecret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

async function summary(db: SupabaseClient, request: Request) {
  const [key, hook, plans] = await Promise.all([
    getSecret(db, "pagarme_secret_key"),
    getSecret(db, "pagarme_webhook_secret"),
    db
      .from("plans")
      .select("id,name,description,price_monthly,is_active,pagarme_plan_id")
      .order("sort_order")
      .order("price_monthly"),
  ]);
  if (plans.error) throw new Error(plans.error.message);
  return {
    configured: key !== null,
    testMode: key ? isTestKey(key) : false,
    keyEnding: key ? key.slice(-4) : null,
    webhookUrl: hook ? `${siteOrigin(request)}/api/public/cobranca/${hook}` : null,
    plans: ((plans.data ?? []) as PlanRow[]).map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price_monthly),
      active: p.is_active,
      published: p.pagarme_plan_id !== null,
    })),
  };
}

export const Route = createFileRoute("/api/central/cobranca")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        try {
          return reply(await summary(ctx.admin, request));
        } catch (e) {
          return reply({ error: e instanceof Error ? e.message : "Erro ao ler a cobrança." }, 500);
        }
      },
      POST: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];
        const db = ctx.admin;
        try {
          if (action === "sync-store") {
            // Confere na Stone uma loja e devolve o que foi encontrado (diagnóstico para a Central).
            const storeId = typeof body?.["storeId"] === "string" ? body["storeId"] : "";
            if (!/^[0-9a-f-]{36}$/i.test(storeId)) return reply({ error: "Loja inválida." }, 400);
            const key = await getSecret(db, "pagarme_secret_key");
            if (!key) return reply({ error: "Salve a chave da Stone primeiro." }, 409);
            const notes: string[] = [];
            const result = await syncStore(db, pagarmeClients(key), storeId, notes);
            return reply({ ...result, notes });
          } else if (action === "save-key") {
            const key = typeof body?.["key"] === "string" ? body["key"].trim() : "";
            const invalid = validateSecretKey(key);
            if (invalid) return reply({ error: invalid }, 400);
            // Testa a chave antes de salvar (lista um cliente, sem mudar nada na Stone).
            await createPagarmeClient(key)("/customers?size=1");
            // Teste e produção têm planos separados na Stone: ao trocar de ambiente, os planos
            // precisam ser publicados de novo.
            const previous = await getSecret(db, "pagarme_secret_key");
            if (!previous || isTestKey(previous) !== isTestKey(key)) {
              const cleared = await db
                .from("plans")
                .update({ pagarme_plan_id: null })
                .not("pagarme_plan_id", "is", null);
              if (cleared.error) throw new Error(cleared.error.message);
            }
            await setSecret(db, "pagarme_secret_key", key);
            if (!(await getSecret(db, "pagarme_webhook_secret")))
              await setSecret(db, "pagarme_webhook_secret", randomSecret());
          } else if (action === "remove-key") {
            await setSecret(db, "pagarme_secret_key", null);
          } else if (action === "publish-plans") {
            const key = await getSecret(db, "pagarme_secret_key");
            if (!key) return reply({ error: "Salve a chave da Stone primeiro." }, 409);
            const api = createPagarmeClient(key);
            const { data, error } = await db
              .from("plans")
              .select("id,name,description,price_monthly,is_active,pagarme_plan_id")
              .eq("is_active", true)
              .is("pagarme_plan_id", null);
            if (error) throw new Error(error.message);
            for (const plan of (data ?? []) as PlanRow[]) {
              const cents = toCents(Number(plan.price_monthly));
              if (cents <= 0) continue;
              const created = await api<{ id?: string }>("/plans", {
                method: "POST",
                body: buildPlanPayload(plan, cents),
              });
              if (!created.id) throw new PagarmeError("A Stone não devolveu o plano criado.", 502);
              const saved = await db
                .from("plans")
                .update({ pagarme_plan_id: created.id })
                .eq("id", plan.id);
              if (saved.error) throw new Error(saved.error.message);
            }
          } else {
            return reply({ error: "Ação inválida." }, 400);
          }
          return reply(await summary(db, request));
        } catch (e) {
          const status = e instanceof PagarmeError ? (e.status === 401 ? 400 : 502) : 500;
          return reply({ error: e instanceof Error ? e.message : "Erro na cobrança." }, status);
        }
      },
    },
  },
});
