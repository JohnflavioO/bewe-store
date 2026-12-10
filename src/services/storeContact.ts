import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { currentStoreId } from "@/lib/currentStore";
import { EMPTY_CONTACT, parseContact, type StoreContact } from "@/lib/storeContact";

export const STORE_CONTACT_KEY = ["store-contact"] as const;

/** Redes e WhatsApp da loja. Qualquer falha (tabela ainda não criada, rede) = sem contato. */
export async function fetchStoreContact(): Promise<StoreContact> {
  if (!isSupabaseConfigured()) return EMPTY_CONTACT;
  try {
    const { data, error } = await getSupabase()
      .from("storefront_contact")
      .select("whatsapp,whatsapp_message,whatsapp_position,social")
      .eq("store_id", await currentStoreId())
      .maybeSingle();
    if (error || !data) return EMPTY_CONTACT;
    return parseContact(data);
  } catch {
    return EMPTY_CONTACT;
  }
}
