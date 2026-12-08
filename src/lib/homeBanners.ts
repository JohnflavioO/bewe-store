import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase";

export type BannerAudience = "todos" | "revendedor";

export const BANNER_AUDIENCE_LABEL: Record<BannerAudience, string> = {
  todos: "Todos os visitantes",
  revendedor: "Somente revendedores aprovados",
};

/** 42703/PGRST204 = coluna inexistente: a migração 20261202100000 ainda não foi aplicada. */
export const isMissingAudienceColumn = (
  error: { code?: string; message?: string } | null | undefined,
) =>
  !!error &&
  (error.code === "42703" || error.code === "PGRST204" || /audience/.test(error.message ?? ""));

/**
 * Ordem de exibição na home: banners de revenda primeiro, depois os gerais, cada grupo pela
 * ordem definida no admin. Quem vê cada banner é decidido pelo banco (RLS); aqui só se ordena.
 */
export function orderBannersForViewer<
  T extends { audience?: BannerAudience | null | undefined; sort_order: number },
>(slides: T[]): T[] {
  const rank = (slide: T) => (slide.audience === "revendedor" ? 0 : 1);
  return [...slides].sort((a, b) => rank(a) - rank(b) || a.sort_order - b.sort_order);
}

const HOME_BANNER_COLUMNS =
  "id,eyebrow,title,description,image_url,mobile_image_url,button_label,button_url,open_in_new_tab,sort_order,is_mini_banner,is_active";

/**
 * Banners ativos que o visitante atual pode ver (o RLS do banco filtra pelo papel),
 * com os de revenda primeiro. Antes da migração de público, lê sem a coluna nova.
 */
export async function fetchHomeBanners(client: SupabaseClient = getSupabase()) {
  const run = (columns: string) =>
    client
      .from("homepage_hero_slides")
      .select(columns)
      .eq("is_active", true)
      .order("sort_order")
      .order("created_at");
  let result = await run(`${HOME_BANNER_COLUMNS},audience`);
  if (isMissingAudienceColumn(result.error)) result = await run(HOME_BANNER_COLUMNS);
  if (result.error) throw result.error;
  return orderBannersForViewer(
    (result.data ?? []) as unknown as {
      audience?: BannerAudience | null | undefined;
      sort_order: number;
    }[],
  );
}
