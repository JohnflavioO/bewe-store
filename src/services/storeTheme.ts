import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { currentStoreId } from "@/lib/currentStore";
import { DEFAULT_THEME, parseTheme, type StoreTheme } from "@/lib/storeTheme";

export const STORE_THEME_KEY = ["store-theme"] as const;

/**
 * Lê o tema da loja. Qualquer falha (tabela ainda não criada, rede) volta às cores
 * padrão: a vitrine nunca deixa de abrir por causa do tema.
 */
export async function fetchStoreTheme(): Promise<StoreTheme> {
  if (!isSupabaseConfigured()) return DEFAULT_THEME;
  try {
    const { data, error } = await getSupabase()
      .from("storefront_theme")
      .select("colors")
      .eq("store_id", await currentStoreId())
      .maybeSingle();
    if (error || !data) return DEFAULT_THEME;
    return parseTheme((data as { colors: unknown }).colors);
  } catch {
    return DEFAULT_THEME;
  }
}
