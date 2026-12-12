import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Respostas da cobrança nunca vão para cache. */
export const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

type Secret = "pagarme_secret_key" | "pagarme_webhook_secret";

function env() {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  return url && key && serviceKey ? { url, key, serviceKey } : null;
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };

/** Cliente com acesso total (só no servidor). */
export function serviceClient(): SupabaseClient | null {
  const e = env();
  return e ? createClient(e.url, e.serviceKey, options) : null;
}

/** Usuário do pedido (token do Supabase) e um cliente com as regras de acesso dele. */
export async function requestUser(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { error: reply({ error: "Autenticação necessária." }, 401) };
  const e = env();
  if (!e) return { error: reply({ error: "Servidor não configurado." }, 503) };
  const user = createClient(e.url, e.key, {
    ...options,
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user) return { error: reply({ error: "Sessão inválida." }, 401) };
  return { user, auth: data.user, admin: createClient(e.url, e.serviceKey, options) };
}

/**
 * Segredo da cobrança da PLATAFORMA (plano e implantação -> conta da Shopconect): só o salvo
 * pela Central em platform_secrets. Não lê mais PAGARME_SECRET_KEY / PAGARME_WEBHOOK_SECRET,
 * que tinham o mesmo nome usado pelo pagamento das lojas e podiam misturar as duas contas.
 */
export async function getSecret(db: SupabaseClient, name: Secret): Promise<string | null> {
  const { data } = await db.from("platform_secrets").select("value").eq("name", name).maybeSingle();
  const saved = typeof data?.value === "string" ? data.value.trim() : "";
  return saved || null;
}

export async function setSecret(db: SupabaseClient, name: Secret, value: string | null) {
  const result = value
    ? await db
        .from("platform_secrets")
        .upsert({ name, value, updated_at: new Date().toISOString() }, { onConflict: "name" })
    : await db.from("platform_secrets").delete().eq("name", name);
  if (result.error) throw new Error(result.error.message);
}

/** Endereço do site para os links de volta (produção: www.shopconect.com.br). */
export function siteOrigin(request: Request): string {
  const origin = new URL(request.url).origin;
  return /localhost|127\.0\.0\.1/.test(origin) ? origin : origin.replace(/^http:/, "https:");
}
