import type { SupabaseClient } from "@supabase/supabase-js";
import { currentStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";

const HOME_BANNER_COLUMNS =
  "id,eyebrow,title,description,image_url,mobile_image_url,button_label,button_url,open_in_new_tab,sort_order,is_mini_banner,is_active";

/** Banners ativos da home, na ordem definida no admin. O período de exibição é filtrado pelo banco (RLS). */
export async function fetchHomeBanners(client: SupabaseClient = getSupabase()) {
  const store = await currentStoreId();
  const query = (columns: string) =>
    client
      .from("homepage_hero_slides")
      .select(columns)
      .eq("store_id", store)
      .eq("is_active", true)
      .order("sort_order")
      .order("created_at");
  let { data, error } = await query(`${HOME_BANNER_COLUMNS},show_text`);
  // Sem a migração 20261213120000 a coluna show_text não existe: busca sem ela (texto escondido).
  if (error && /show_text/.test(error.message))
    ({ data, error } = await query(HOME_BANNER_COLUMNS));
  if (error) throw error;
  return data ?? [];
}
