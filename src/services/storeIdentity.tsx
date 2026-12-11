import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { BEWE_STORE_ID, currentStoreId } from "@/lib/currentStore";

/** Quem é a loja da vitrine: o nome e se é a Bewê (que tem marca e textos próprios). */
export type StoreIdentity = { id: string; name: string; isBewe: boolean };

export const STORE_IDENTITY_KEY = ["store-identity"] as const;

const BEWE: StoreIdentity = { id: BEWE_STORE_ID, name: "Bewê Acessórios", isBewe: true };

/** Lê o nome da loja do endereço aberto. Qualquer falha cai num nome genérico (nunca na Bewê). */
export async function fetchStoreIdentity(): Promise<StoreIdentity> {
  if (!isSupabaseConfigured()) return BEWE;
  const id = await currentStoreId();
  if (id === BEWE_STORE_ID) return BEWE;
  try {
    const { data } = await getSupabase().from("stores").select("name").eq("id", id).maybeSingle();
    const name = (data as { name?: unknown } | null)?.name;
    return {
      id,
      name: typeof name === "string" && name.trim() ? name.trim() : "Loja",
      isBewe: false,
    };
  } catch {
    return { id, name: "Loja", isBewe: false };
  }
}

/** Identidade da loja já carregada pela raiz (sem piscar o nome da Bewê). */
export function useStoreIdentity(): StoreIdentity {
  const { data } = useQuery({
    queryKey: STORE_IDENTITY_KEY,
    queryFn: fetchStoreIdentity,
    staleTime: 5 * 60_000,
  });
  return data ?? { id: "", name: "", isBewe: false };
}

/** Nome da loja para os títulos das páginas (a raiz devolve a identidade no loader). */
export function storeNameFrom(matches: readonly { loaderData?: unknown }[] | undefined): string {
  const data = matches?.[0]?.loaderData as { store?: StoreIdentity } | undefined;
  return data?.store?.name ?? "";
}

/** Título de página: "Carrinho | Nome da loja". */
export function pageTitle(page: string, matches: readonly { loaderData?: unknown }[] | undefined) {
  const name = storeNameFrom(matches);
  return name ? `${page} | ${name}` : page;
}

/** Nome da loja em texto (para usar no meio do JSX). */
export function StoreName() {
  return <>{useStoreIdentity().name}</>;
}

/** Nome do programa de pontos: "Bewê Pontos" na Bewê, genérico nas outras lojas. */
export function LoyaltyName() {
  return <>{useStoreIdentity().isBewe ? "Bewê Pontos" : "Programa de pontos"}</>;
}
