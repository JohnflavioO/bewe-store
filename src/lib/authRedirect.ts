import { currentStoreId } from "@/lib/currentStore";
import { storeAddress } from "@/lib/platformHost";
import { getSupabase } from "@/lib/supabase";

/**
 * Endereços que o Supabase aceita como volta dos e-mails de conta (confirmação, nova senha,
 * troca de e-mail). Estão na lista "Redirect URLs" do Supabase:
 * *.shopconect.com.br, www.shopconect.com.br, *.vercel.app e o computador local.
 */
export function isAuthRedirectHost(host: string): boolean {
  const name = host.toLowerCase().split(":")[0] ?? "";
  return (
    name === "shopconect.com.br" ||
    name.endsWith(".shopconect.com.br") ||
    name.endsWith(".vercel.app") ||
    name === "localhost" ||
    name === "127.0.0.1"
  );
}

/**
 * Início dos links dos e-mails de conta. Domínios próprios das lojas não estão na lista do
 * Supabase (cada loja teria de ser cadastrada à mão); nesses casos o link volta pelo endereço
 * automático da loja (<endereço>.shopconect.com.br), que sempre é aceito.
 */
export async function authRedirectBase(): Promise<string> {
  const { origin, host } = window.location;
  if (isAuthRedirectHost(host)) return origin;
  try {
    const id = await currentStoreId();
    const { data } = await getSupabase().from("stores").select("slug").eq("id", id).single();
    if (data?.slug) return `https://${storeAddress(data.slug as string)}`;
  } catch {
    // Sem a loja, segue com o endereço atual.
  }
  return origin;
}
