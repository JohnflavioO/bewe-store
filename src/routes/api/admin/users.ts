import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

/**
 * Contas da loja de quem está no painel: a equipe (store_members) e os clientes que compraram
 * ou têm pontos nela. A loja vem só da sessão (my_admin_store_id), nunca do pedido.
 * O login é um só para todas as lojas, então suspender ou reativar uma conta é só para o
 * administrador da plataforma (is_platform_admin).
 */

function getServerConfig() {
  return {
    url: process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "",
    publishableKey:
      process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "",
    serviceRoleKey: process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "",
  };
}

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function authorize(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const { url, publishableKey, serviceRoleKey } = getServerConfig();
  if (!url || !publishableKey || !serviceRoleKey)
    return { response: reply({ error: "Servidor Supabase não configurado." }, 503) } as const;
  if (!token) return { response: reply({ error: "Autenticação necessária." }, 401) } as const;

  const userClient = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user)
    return { response: reply({ error: "Sessão inválida ou expirada." }, 401) } as const;

  const { data: storeId, error: storeError } = await userClient.rpc("my_admin_store_id");
  if (storeError || typeof storeId !== "string")
    return { response: reply({ error: "Acesso restrito à equipe da loja." }, 403) } as const;
  const platform = await userClient.rpc("is_platform_admin");

  return {
    actorId: authData.user.id,
    storeId,
    isPlatformAdmin: platform.data === true,
    adminClient: createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  } as const;
}

type AccountRow = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  banned_until: string | null;
  team_role: string | null;
};

export const Route = createFileRoute("/api/admin/users")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorize(request);
        if ("response" in auth) return auth.response;
        const { data, error } = await auth.adminClient.rpc("store_accounts", {
          p_store: auth.storeId,
        });
        if (error)
          return reply(
            {
              error:
                "Não foi possível carregar as contas da loja. Confira se o SQL de usuários por loja foi aplicado.",
            },
            503,
          );
        const users = ((data ?? []) as AccountRow[]).map((row) => ({
          id: row.user_id,
          email: row.email ?? "",
          fullName: row.full_name ?? "",
          createdAt: row.created_at,
          lastSignInAt: row.last_sign_in_at,
          emailConfirmedAt: row.email_confirmed_at,
          bannedUntil: row.banned_until,
          // Dono ou administrador da loja; quem não é da equipe é cliente.
          role: row.team_role,
        }));
        return reply({ users, total: users.length, canManageAccess: auth.isPlatformAdmin });
      },

      POST: async ({ request }) => {
        const auth = await authorize(request);
        if ("response" in auth) return auth.response;
        if (!auth.isPlatformAdmin)
          return reply(
            {
              error:
                "Suspender ou reativar uma conta vale para todas as lojas da plataforma, por isso só o administrador do Shopconect pode fazer isso.",
            },
            403,
          );

        const body = (await request.json().catch(() => null)) as {
          userId?: unknown;
          action?: unknown;
          reason?: unknown;
          duration?: unknown;
        } | null;
        const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
        const action = body?.action;
        const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
        )
          return reply({ error: "Identificador de usuário inválido." }, 400);
        if (action !== "suspend" && action !== "reactivate")
          return reply({ error: "Ação inválida." }, 400);
        if (reason.length < 5 || reason.length > 1000)
          return reply({ error: "Informe um motivo entre 5 e 1000 caracteres." }, 400);
        const allowedDurations = ["1h", "24h", "7d", "30d", "permanent"] as const;
        const duration = body?.duration;
        if (
          action === "suspend" &&
          !allowedDurations.includes(duration as (typeof allowedDurations)[number])
        )
          return reply({ error: "Selecione um período de suspensão válido." }, 400);
        if (action === "suspend" && userId === auth.actorId)
          return reply({ error: "Você não pode suspender a própria conta administrativa." }, 409);

        // Só contas desta loja; as de outras lojas respondem como inexistentes.
        const { data: accounts, error: accountsError } = await auth.adminClient.rpc(
          "store_accounts",
          { p_store: auth.storeId },
        );
        if (accountsError)
          return reply({ error: "Não foi possível validar a conta de destino." }, 503);
        const target = ((accounts ?? []) as AccountRow[]).find((row) => row.user_id === userId);
        if (!target) return reply({ error: "Usuário não encontrado." }, 404);

        const [{ data: targetRoles, error: targetRoleError }, platformTarget] = await Promise.all([
          auth.adminClient.from("user_roles").select("role").eq("user_id", userId),
          auth.adminClient.from("platform_admins").select("user_id").eq("user_id", userId),
        ]);
        if (targetRoleError || platformTarget.error)
          return reply({ error: "Não foi possível validar o perfil da conta de destino." }, 502);
        const isAdmin =
          target.team_role !== null ||
          (platformTarget.data ?? []).length > 0 ||
          (targetRoles ?? []).some((item) => ["admin", "super_admin"].includes(String(item.role)));
        // Protege todas as contas administrativas até existir uma regra explícita para delegação e recuperação.
        if (action === "suspend" && isAdmin)
          return reply(
            {
              error:
                "Contas administrativas não podem ser suspensas por esta tela. Use o fluxo de recuperação administrativa.",
            },
            409,
          );

        const banDuration = duration === "permanent" ? "876000h" : String(duration ?? "7d");
        const auditReason =
          action === "suspend"
            ? `${reason} [Duração: ${duration === "permanent" ? "até reativação manual" : duration}]`
            : reason;
        const { error: updateError } = await auth.adminClient.auth.admin.updateUserById(userId, {
          ban_duration: action === "suspend" ? banDuration : "none",
        });
        if (updateError)
          return reply({ error: "Não foi possível alterar o acesso desta conta." }, 502);

        const { error: auditError } = await auth.adminClient
          .from("admin_user_access_audit")
          .insert({
            store_id: auth.storeId,
            actor_user_id: auth.actorId,
            target_user_id: userId,
            action,
            reason: auditReason,
          });
        if (auditError)
          // Não desfaz o bloqueio se a auditoria falhar; sinaliza explicitamente para correção operacional.
          return reply(
            {
              error:
                "O acesso foi atualizado, mas não foi possível registrar a auditoria. Verifique a migração admin_user_access_audit.",
            },
            500,
          );
        return reply({ success: true, userId, action });
      },
    },
  },
});
