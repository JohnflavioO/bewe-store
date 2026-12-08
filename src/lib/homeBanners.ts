import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase";

const HOME_BANNER_COLUMNS =
  "id,eyebrow,title,description,image_url,mobile_image_url,button_label,button_url,open_in_new_tab,sort_order,is_mini_banner,is_active";

/** Banners ativos da home, na ordem definida no admin. O período de exibição é filtrado pelo banco (RLS). */
export async function fetchHomeBanners(client: SupabaseClient = getSupabase()) {
  const { data, error } = await client
    .from("homepage_hero_slides")
    .select(HOME_BANNER_COLUMNS)
    .eq("is_active", true)
    .order("sort_order")
    .order("created_at");
  if (error) throw error;
  return data ?? [];
}
