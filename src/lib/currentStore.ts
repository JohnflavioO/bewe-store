import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/** Loja nº 1 da plataforma (Bewê), com id fixo no banco (migração 20261215120000_lojas_base). */
export const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";

/** Endereço que o visitante abriu: no servidor, o da requisição; no navegador, o da barra. */
export const currentHost = createIsomorphicFn()
  .server(() => {
    try {
      return getRequestHost({ xForwardedHost: true }) ?? "";
    } catch {
      return "";
    }
  })
  .client(() => window.location.host);

const CACHE_MS = 5 * 60_000;
const storeByHost = new Map<string, { id: Promise<string>; at: number }>();

async function lookupStore(host: string): Promise<string> {
  try {
    const { data, error } = await getSupabase().rpc("storefront_store_id", { p_host: host });
    // Sem a migração 20261217120000 a função não existe: a loja é a Bewê.
    if (error || typeof data !== "string") return BEWE_STORE_ID;
    return data;
  } catch {
    return BEWE_STORE_ID;
  }
}

/**
 * Loja que o visitante está vendo, pelo endereço (domínio verificado da loja).
 * Endereço desconhecido (localhost, prévias da Vercel, domínio atual) abre a Bewê.
 */
export function currentStoreId(): Promise<string> {
  const host = (currentHost() ?? "").toLowerCase();
  if (!host || !isSupabaseConfigured()) return Promise.resolve(BEWE_STORE_ID);
  const cached = storeByHost.get(host);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.id;
  const id = lookupStore(host);
  storeByHost.set(host, { id, at: Date.now() });
  return id;
}

/**
 * Loja que o usuário logado administra no painel, ou null se ele não administra nenhuma.
 * Sem a migração 20261217120000, quem é admin (regra antiga) administra a Bewê.
 */
export async function myAdminStoreId(): Promise<string | null> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("my_admin_store_id");
  if (!error) return typeof data === "string" ? data : null;
  const legacy = await sb.rpc("has_role", { _role: "admin" });
  return legacy.data === true ? BEWE_STORE_ID : null;
}

const adminStoreByUser = new Map<string, Promise<string>>();

/** Loja do painel para o usuário logado (guardada por usuário). Falha se ele não for admin. */
export async function adminStoreId(): Promise<string> {
  const { data } = await getSupabase().auth.getSession();
  const userId = data.session?.user.id ?? "";
  let store = adminStoreByUser.get(userId);
  if (!store) {
    store = myAdminStoreId().then((id) => {
      if (!id) throw new Error("Esta conta não administra nenhuma loja.");
      return id;
    });
    store.catch(() => adminStoreByUser.delete(userId));
    adminStoreByUser.set(userId, store);
  }
  return store;
}

/** Loja da página aberta: no painel (/admin), a do lojista; na vitrine, a do endereço. */
export function pageStoreId(): Promise<string> {
  const inAdmin = typeof window !== "undefined" && window.location.pathname.startsWith("/admin");
  return inAdmin ? adminStoreId() : currentStoreId();
}

/** Administrador geral da plataforma (tabela platform_admins). Falha de rede = não. */
export async function isPlatformAdmin(): Promise<boolean> {
  try {
    const { data } = await getSupabase().rpc("is_platform_admin");
    return data === true;
  } catch {
    return false;
  }
}
