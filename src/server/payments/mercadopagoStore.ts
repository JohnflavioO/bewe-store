import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptCredentials } from "./credentials";
import {
  accountLabel,
  checkPayment,
  exchangeCode,
  getPayment,
  MercadoPagoError,
  mpAccountFrom,
  mpCredentials,
  paymentIdFrom,
  readState,
  refreshAccount,
  validSignature,
  type MercadoPagoAccount,
  type MercadoPagoApp,
} from "./mercadopago";
import { credentialsOf, type ConnectionRow } from "./storeConnections";

type Env = Record<string, string | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id,store_id,provider,environment,status,credentials_ciphertext,credentials_iv,credentials_tag,credentials_key_version";
const WEEK = 7 * 86400000;

/**
 * Token válido da conexão. Se vence em menos de 7 dias, renova e grava (mesma conexão). Se o
 * lojista tirou o acesso no Mercado Pago, a conexão é desligada e a loja para de vender por
 * ela (null).
 */
export async function freshMpAccount(
  db: SupabaseClient,
  row: ConnectionRow,
  account: MercadoPagoAccount,
  app: MercadoPagoApp,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<MercadoPagoAccount | null> {
  if (account.expiresAt - now > WEEK) return account;
  let next: MercadoPagoAccount;
  try {
    next = await refreshAccount(app, account, fetchImpl, now);
  } catch (e) {
    if (e instanceof MercadoPagoError && (e.status === 400 || e.status === 401)) {
      await db.rpc("store_payment_revoked", { p_store: row.store_id, p_connection: row.id });
      return null;
    }
    // Falha passageira: o token antigo ainda vale até vencer.
    return account.expiresAt > now ? account : null;
  }
  const enc = encryptCredentials(
    mpCredentials(next),
    { connectionId: row.id, storeId: row.store_id, provider: "mercadopago" },
    env,
  );
  await db.rpc("store_payment_update_credentials", {
    p_store: row.store_id,
    p_connection: row.id,
    p_ciphertext: enc.ciphertext,
    p_iv: enc.iv,
    p_tag: enc.tag,
    p_key_version: enc.keyVersion,
  });
  return next;
}

export type OAuthResult =
  | { ok: true; environment: "test" | "production" }
  | { ok: false; reason: "bad_state" | "denied" | "exchange_failed" | "save_failed" };

/**
 * Volta do Mercado Pago depois que o lojista autorizou. O state assinado diz a loja e quem
 * clicou (só dono/admin consegue gerar). Liga Pix, cartão e boleto à conta (só produção vende).
 */
export async function completeMpOAuth(
  db: SupabaseClient,
  input: { code: string | null; state: string | null },
  app: MercadoPagoApp,
  appBaseUrl: string,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthResult> {
  const state = input.state ? readState(input.state, env) : null;
  if (!state) return { ok: false, reason: "bad_state" };
  if (!input.code) return { ok: false, reason: "denied" };
  let account: MercadoPagoAccount;
  try {
    account = await exchangeCode(app, appBaseUrl, input.code, fetchImpl);
  } catch {
    return { ok: false, reason: "exchange_failed" };
  }
  const label = await accountLabel(account.accessToken, fetchImpl);
  const connectionId = crypto.randomUUID();
  const environment = account.liveMode ? "production" : "test";
  const enc = encryptCredentials(
    mpCredentials(account),
    { connectionId, storeId: state.storeId, provider: "mercadopago" },
    env,
  );
  const { error } = await db.rpc("store_payment_connect", {
    p_store: state.storeId,
    p_provider: "mercadopago",
    p_environment: environment,
    p_id: connectionId,
    p_account_label: label,
    p_secret_last4: "",
    p_ciphertext: enc.ciphertext,
    p_iv: enc.iv,
    p_tag: enc.tag,
    p_key_version: enc.keyVersion,
    p_actor: state.actorId,
    p_source: "oauth",
  });
  if (error) return { ok: false, reason: "save_failed" };
  if (environment === "production")
    for (const method of ["pix", "credit_card", "boleto"]) {
      const { error: e } = await db.rpc("store_payment_set_method", {
        p_store: state.storeId,
        p_method: method,
        p_connection: connectionId,
        p_actor: state.actorId,
      });
      if (e) return { ok: false, reason: "save_failed" };
    }
  return { ok: true, environment };
}

export type MpWebhookResult = { http: number; outcome: string };

/**
 * Aviso do Mercado Pago para UMA conexão de loja. O aviso só dá o id do pagamento; o pagamento
 * é consultado com o token DESSA conexão e só vale se for de um pedido feito com ela, da mesma
 * loja, em reais e no valor exato. Repetições não duplicam (apply_payment_status).
 */
export async function handleMpWebhook(
  db: SupabaseClient,
  input: {
    connectionId: string;
    body: unknown;
    url: URL;
    signature: string | null;
    requestId: string | null;
  },
  app: MercadoPagoApp,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<MpWebhookResult> {
  if (!UUID.test(input.connectionId)) return { http: 404, outcome: "unknown_connection" };
  const paymentId = paymentIdFrom(input.body, input.url);
  if (!paymentId) return { http: 200, outcome: "ignored" };
  if (
    !validSignature(
      app.webhookSecret,
      { signature: input.signature, requestId: input.requestId },
      paymentId,
    )
  )
    return { http: 401, outcome: "bad_signature" };

  const { data: row, error } = await db
    .from("store_payment_connections")
    .select(COLUMNS)
    .eq("id", input.connectionId)
    .eq("provider", "mercadopago")
    .maybeSingle();
  if (error) return { http: 503, outcome: "db_error" };
  if (!row) return { http: 404, outcome: "unknown_connection" };
  const connection = row as ConnectionRow;
  let account;
  try {
    account = mpAccountFrom(credentialsOf(connection, env));
  } catch {
    return { http: 503, outcome: "credentials_unavailable" };
  }
  if (!account) return { http: 503, outcome: "credentials_unavailable" };
  const fresh = await freshMpAccount(db, connection, account, app, env, fetchImpl);
  if (!fresh) return { http: 200, outcome: "access_revoked" };

  let payment: unknown;
  try {
    payment = await getPayment(fresh.accessToken, paymentId, fetchImpl);
  } catch {
    return { http: 502, outcome: "provider_unavailable" };
  }
  const ref = (payment as { external_reference?: unknown } | null)?.external_reference;
  if (typeof ref !== "string" || !UUID.test(ref)) return { http: 200, outcome: "unknown_order" };

  const { data: order, error: orderError } = await db
    .from("orders")
    .select("id,store_id,total,provider,payment_connection_id")
    .eq("id", ref)
    .maybeSingle();
  if (orderError) return { http: 503, outcome: "db_error" };
  if (
    !order ||
    order.provider !== "mercadopago" ||
    order.payment_connection_id !== connection.id ||
    order.store_id !== connection.store_id
  )
    return { http: 200, outcome: "order_not_from_connection" };

  const check = checkPayment(payment, { orderId: order.id, total: Number(order.total) });
  if (!check.ok) return { http: 200, outcome: check.reason };
  if (check.status === "pending") return { http: 200, outcome: "pending" };

  const { data: status, error: applyError } = await db.rpc("apply_payment_status", {
    p_order_id: order.id,
    p_provider: "mercadopago",
    p_charge_id: paymentId,
    p_status: check.status,
    p_event_id: `mercadopago:${paymentId}:${check.status}`,
    p_amount: check.amount,
  });
  if (applyError) {
    const code = (applyError as { code?: string }).code;
    if (code === "23514" || code === "P0002" || code === "22023")
      return { http: 200, outcome: `rejected_${code}` };
    return { http: 500, outcome: "db_error" };
  }
  return { http: 200, outcome: String(status) };
}
