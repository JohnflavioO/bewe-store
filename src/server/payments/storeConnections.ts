import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptCredentials } from "./credentials";
import {
  infinitePayAccountFrom,
  legacyInfinitePayAccount,
  type InfinitePayAccount,
} from "./infinitepay-config";

/**
 * Conexões de pagamento da LOJA (vendas ao consumidor -> conta do lojista).
 * Não tem relação com a cobrança da Central (plano/implantação -> Shopconect).
 *
 * Regra principal (fail-closed): loja sem conexão ativa não vende. Nunca se usa a conta de
 * outra loja, da Bewê ou da Shopconect como reserva.
 */
export const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";

/** Provedores que o checkout já sabe usar. Os outros entram nos próximos PRs. */
export const CHECKOUT_PROVIDERS = ["infinitepay"] as const;
export type CheckoutProviderName = (typeof CHECKOUT_PROVIDERS)[number];

export type ConnectionRow = {
  id: string;
  store_id: string;
  provider: string;
  environment: "test" | "production";
  status: "active" | "replaced" | "disconnected";
  credentials_ciphertext: string;
  credentials_iv: string;
  credentials_tag: string;
  credentials_key_version: number;
};

const CONNECTION_COLUMNS =
  "id,store_id,provider,environment,status,credentials_ciphertext,credentials_iv,credentials_tag,credentials_key_version";

/** Conta que vai receber: de uma conexão da loja, ou (só na transição) a antiga da Bewê. */
export type ResolvedAccount =
  | {
      kind: "connection";
      connectionId: string;
      provider: "infinitepay";
      account: InfinitePayAccount;
    }
  | { kind: "legacy"; connectionId: null; provider: "infinitepay"; account: InfinitePayAccount };

type Env = Record<string, string | undefined>;

export function infinitePayAccountOf(row: ConnectionRow, env: Env = process.env) {
  const credentials = decryptCredentials(
    {
      ciphertext: row.credentials_ciphertext,
      iv: row.credentials_iv,
      tag: row.credentials_tag,
      keyVersion: row.credentials_key_version,
    },
    { connectionId: row.id, storeId: row.store_id, provider: row.provider },
    env,
  );
  return infinitePayAccountFrom(credentials);
}

/**
 * TRANSIÇÃO (sai no PR 1b): a Bewê usa as variáveis antigas só enquanto não tem nenhuma
 * conexão no banco. Depois da migração (ou se o lojista conectar/desconectar), nunca mais.
 */
export function legacyAllowed(storeId: string, storeHasAnyConnection: boolean) {
  return storeId === BEWE_STORE_ID && !storeHasAnyConnection;
}

async function storeHasAnyConnection(db: SupabaseClient, storeId: string) {
  const { count, error } = await db
    .from("store_payment_connections")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId);
  if (error) throw new Error("payment_connections_unavailable");
  return (count ?? 0) > 0;
}

/**
 * Conexão para um pedido NOVO da loja: uma conexão ativa, ligada a alguma forma de pagamento,
 * de um provedor que o checkout já usa. Sem isso, null (a venda não finaliza).
 */
export async function resolveCheckoutAccount(
  db: SupabaseClient,
  storeId: string,
  env: Env = process.env,
): Promise<ResolvedAccount | null> {
  const { data, error } = await db
    .from("store_payment_methods")
    .select(`method, connection:store_payment_connections!inner(${CONNECTION_COLUMNS})`)
    .eq("store_id", storeId);
  if (error) throw new Error("payment_methods_unavailable");
  const connections = new Map<string, ConnectionRow>();
  for (const row of (data ?? []) as unknown as { connection: ConnectionRow | ConnectionRow[] }[]) {
    const c = Array.isArray(row.connection) ? row.connection[0] : row.connection;
    if (
      c &&
      c.store_id === storeId &&
      c.status === "active" &&
      (CHECKOUT_PROVIDERS as readonly string[]).includes(c.provider)
    )
      connections.set(c.id, c);
  }
  // Por enquanto o checkout abre um provedor só por pedido (a InfinitePay faz Pix e cartão).
  const chosen = [...connections.values()][0];
  if (chosen) {
    const account = infinitePayAccountOf(chosen, env);
    return account
      ? { kind: "connection", connectionId: chosen.id, provider: "infinitepay", account }
      : null;
  }
  if (legacyAllowed(storeId, await storeHasAnyConnection(db, storeId))) {
    const account = legacyInfinitePayAccount(env);
    if (account) return { kind: "legacy", connectionId: null, provider: "infinitepay", account };
  }
  return null;
}

export type OrderForPayment = {
  id: string;
  store_id: string;
  provider: string | null;
  payment_connection_id: string | null;
};

/**
 * Conta para CONFIRMAR um pedido já criado: sempre a conexão gravada no pedido, mesmo que
 * depois tenha sido trocada ou desconectada. Nunca a conexão atual da loja nem a de outra loja.
 */
export async function resolveOrderAccount(
  db: SupabaseClient,
  order: OrderForPayment,
  env: Env = process.env,
): Promise<ResolvedAccount | null> {
  if (order.provider !== "infinitepay") return null;
  if (order.payment_connection_id) {
    const { data, error } = await db
      .from("store_payment_connections")
      .select(CONNECTION_COLUMNS)
      .eq("id", order.payment_connection_id)
      .maybeSingle();
    if (error) throw new Error("payment_connection_unavailable");
    const row = data as ConnectionRow | null;
    if (!row || row.store_id !== order.store_id || row.provider !== order.provider) return null;
    const account = infinitePayAccountOf(row, env);
    return account
      ? { kind: "connection", connectionId: row.id, provider: "infinitepay", account }
      : null;
  }
  if (legacyAllowed(order.store_id, await storeHasAnyConnection(db, order.store_id))) {
    const account = legacyInfinitePayAccount(env);
    if (account) return { kind: "legacy", connectionId: null, provider: "infinitepay", account };
  }
  return null;
}
