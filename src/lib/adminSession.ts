import type { SupabaseClient } from "@supabase/supabase-js";

export const ADMIN_SESSION_EXPIRED =
  "Sua sessão de administrador expirou. Saia e entre novamente no admin para continuar.";

/**
 * Garante uma sessão válida antes de gravar algo como admin.
 * Se a página ficou aberta muito tempo e o token venceu, o Supabase manda a
 * requisição como visitante e o banco recusa com "row-level security".
 * Aqui renovamos o token quando falta pouco para vencer e avisamos com clareza
 * quando a sessão já não existe.
 */
export async function ensureAdminSession(client: SupabaseClient, now: () => number = Date.now) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error(ADMIN_SESSION_EXPIRED);
  const expiresAtMs = (data.session.expires_at ?? 0) * 1000;
  if (expiresAtMs - now() > 60_000) return data.session;
  const refreshed = await client.auth.refreshSession();
  if (refreshed.error || !refreshed.data.session) throw new Error(ADMIN_SESSION_EXPIRED);
  return refreshed.data.session;
}

/** Traduz recusas de permissão do banco/storage para uma mensagem que o admin entende. */
export function friendlyAdminError(
  error: unknown,
  fallback = "Não foi possível concluir a operação.",
) {
  const raw =
    error && typeof error === "object"
      ? (error as { message?: unknown; code?: unknown; statusCode?: unknown })
      : {};
  const message =
    typeof raw.message === "string" ? raw.message : error instanceof Error ? error.message : "";
  const code = String(raw.code ?? raw.statusCode ?? "");
  if (
    /row-level security/i.test(message) ||
    code === "42501" ||
    code === "AccessDenied" ||
    code === "403"
  ) {
    return "Sem permissão para salvar: sua sessão de administrador expirou ou esta conta não é admin. Saia e entre novamente.";
  }
  return message || fallback;
}
