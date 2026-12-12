import type { InfinitePayConfig } from "./infinitepay";

type Env = Record<string, string | undefined>;

/**
 * Configuração da plataforma para o checkout das lojas (não é de nenhuma conta): endereço do
 * site, para o retorno e o aviso de pagamento, e acesso do servidor ao banco.
 */
export type PaymentPlatformEnv = Pick<
  InfinitePayConfig,
  "appBaseUrl" | "supabaseUrl" | "serviceRoleKey"
>;

export function paymentPlatformEnv(env: Env = process.env): PaymentPlatformEnv | null {
  const appBaseUrl = (
    env["APP_BASE_URL"] ??
    (env["VERCEL_PROJECT_PRODUCTION_URL"] ? `https://${env["VERCEL_PROJECT_PRODUCTION_URL"]}` : "")
  ).replace(/\/$/, "");
  const supabaseUrl = env["SUPABASE_URL"] ?? env["VITE_SUPABASE_URL"] ?? "";
  const serviceRoleKey = env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  if (!/^https:\/\//i.test(appBaseUrl) || !supabaseUrl || !serviceRoleKey) return null;
  return { appBaseUrl, supabaseUrl, serviceRoleKey };
}

/** Conta InfinitePay de UMA loja (vem da conexão da loja, decriptada no servidor). */
export type InfinitePayAccount = { apiKey: string; handle: string };

export function infinitePayAccountFrom(
  credentials: Record<string, string>,
): InfinitePayAccount | null {
  const apiKey = credentials["api_key"] ?? "";
  const handle = (credentials["handle"] ?? "").replace(/^\$/, "").trim();
  if (!apiKey.startsWith("inchk_") || !handle) return null;
  return { apiKey, handle };
}

export const infinitePayConfigFrom = (
  platform: PaymentPlatformEnv,
  account: InfinitePayAccount,
): InfinitePayConfig => ({ ...platform, ...account });

/**
 * TRANSIÇÃO — sai no PR 1b. Conta antiga da Bewê nas variáveis do servidor.
 * Só é usada para a Bewê, e só enquanto a Bewê não tem nenhuma conexão no banco (antes da
 * migração). Nenhuma outra loja usa estas variáveis.
 */
export function legacyInfinitePayAccount(env: Env = process.env): InfinitePayAccount | null {
  if (env["INFINITEPAY_ENABLED"] !== "true") return null;
  return infinitePayAccountFrom({
    api_key: env["INFINITEPAY_API_KEY"] ?? "",
    handle: env["INFINITEPAY_HANDLE"] ?? "",
  });
}
