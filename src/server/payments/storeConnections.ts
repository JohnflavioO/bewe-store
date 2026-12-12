import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptCredentials } from "./credentials";
import { mpAccountFrom, type MercadoPagoAccount } from "./mercadopago";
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

/** Provedores que o checkout sabe usar. */
export const CHECKOUT_PROVIDERS = ["infinitepay", "pagarme", "mercadopago"] as const;

/** Conta Stone/Pagar.me de UMA loja. O token protege o endereço do aviso dessa conexão. */
export type PagarmeAccount = { secretKey: string; webhookToken: string };

export function pagarmeAccountFrom(credentials: Record<string, string>): PagarmeAccount | null {
  const secretKey = credentials["secret_key"] ?? "";
  const webhookToken = credentials["webhook_token"] ?? "";
  if (!secretKey.startsWith("sk_") || webhookToken.length < 32) return null;
  return { secretKey, webhookToken };
}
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
  | {
      kind: "connection";
      connectionId: string;
      provider: "pagarme";
      account: PagarmeAccount;
      /** Formas que esta conexão atende no checkout (pix, credit_card, boleto). */
      methods: string[];
    }
  | {
      kind: "connection";
      connectionId: string;
      provider: "mercadopago";
      account: MercadoPagoAccount;
      methods: string[];
      /** Linha da conexão, para renovar o token quando vencer. */
      row: ConnectionRow;
    }
  | { kind: "legacy"; connectionId: null; provider: "infinitepay"; account: InfinitePayAccount };

type Env = Record<string, string | undefined>;

export function credentialsOf(row: ConnectionRow, env: Env = process.env) {
  return decryptCredentials(
    {
      ciphertext: row.credentials_ciphertext,
      iv: row.credentials_iv,
      tag: row.credentials_tag,
      keyVersion: row.credentials_key_version,
    },
    { connectionId: row.id, storeId: row.store_id, provider: row.provider },
    env,
  );
}

export function infinitePayAccountOf(row: ConnectionRow, env: Env = process.env) {
  return infinitePayAccountFrom(credentialsOf(row, env));
}

/** Decripta a conta da conexão conforme o provedor. */
export function accountOf(
  row: ConnectionRow,
  methods: string[],
  env: Env = process.env,
): ResolvedAccount | null {
  if (row.provider === "infinitepay") {
    const account = infinitePayAccountOf(row, env);
    return account
      ? { kind: "connection", connectionId: row.id, provider: "infinitepay", account }
      : null;
  }
  if (row.provider === "mercadopago") {
    const account = mpAccountFrom(credentialsOf(row, env));
    return account
      ? { kind: "connection", connectionId: row.id, provider: "mercadopago", account, methods, row }
      : null;
  }
  if (row.provider === "pagarme") {
    const account = pagarmeAccountFrom(credentialsOf(row, env));
    return account
      ? { kind: "connection", connectionId: row.id, provider: "pagarme", account, methods }
      : null;
  }
  return null;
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
  const connections = new Map<string, { row: ConnectionRow; methods: string[] }>();
  for (const row of (data ?? []) as unknown as {
    method: string;
    connection: ConnectionRow | ConnectionRow[];
  }[]) {
    const c = Array.isArray(row.connection) ? row.connection[0] : row.connection;
    if (
      c &&
      c.store_id === storeId &&
      c.status === "active" &&
      // Chave de teste nunca recebe venda de verdade: só conexão de produção vende.
      c.environment === "production" &&
      (CHECKOUT_PROVIDERS as readonly string[]).includes(c.provider)
    ) {
      const entry = connections.get(c.id) ?? { row: c, methods: [] };
      entry.methods.push(row.method);
      connections.set(c.id, entry);
    }
  }
  // Um provedor por pedido: o que atende mais formas de pagamento da loja.
  const chosen = [...connections.values()].sort((a, b) => b.methods.length - a.methods.length)[0];
  if (chosen) return accountOf(chosen.row, chosen.methods.sort(), env);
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
  if (
    order.provider !== "infinitepay" &&
    order.provider !== "pagarme" &&
    order.provider !== "mercadopago"
  )
    return null;
  if (order.payment_connection_id) {
    const { data, error } = await db
      .from("store_payment_connections")
      .select(CONNECTION_COLUMNS)
      .eq("id", order.payment_connection_id)
      .maybeSingle();
    if (error) throw new Error("payment_connection_unavailable");
    const row = data as ConnectionRow | null;
    if (!row || row.store_id !== order.store_id || row.provider !== order.provider) return null;
    return accountOf(row, [], env);
  }
  if (order.provider !== "infinitepay") return null;
  if (legacyAllowed(order.store_id, await storeHasAnyConnection(db, order.store_id))) {
    const account = legacyInfinitePayAccount(env);
    if (account) return { kind: "legacy", connectionId: null, provider: "infinitepay", account };
  }
  return null;
}
