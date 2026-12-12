import type { SupabaseClient } from "@supabase/supabase-js";
import { createPagarmeClient, type PagarmeRequest } from "@/server/billing/pagarme";
import { safeEqual } from "./pagarme";
import { checkStoneOrder, stoneOrderIdFrom } from "./pagarmeStore";
import { credentialsOf, pagarmeAccountFrom, type ConnectionRow } from "./storeConnections";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id,store_id,provider,environment,status,credentials_ciphertext,credentials_iv,credentials_tag,credentials_key_version";

export type StoneWebhookResult = { http: number; outcome: string };

/**
 * Aviso da Stone para UMA conexão de loja (/api/public/pagarme/<conexão>/<token>).
 * O aviso não é confiável: só traz o id do pedido da Stone. O pedido é consultado na Stone com
 * a chave DESSA conexão e só é aceito se o código for um pedido nosso feito com essa mesma
 * conexão, da mesma loja, e no valor certo. Repetições não duplicam (apply_payment_status).
 * Conexão trocada ou desconectada continua confirmando os pedidos feitos com ela.
 */
export async function handleStoneWebhook(
  db: SupabaseClient,
  input: { connectionId: string; token: string; body: unknown },
  env: Record<string, string | undefined> = process.env,
  apiFor: (secretKey: string) => PagarmeRequest = (k) => createPagarmeClient(k),
): Promise<StoneWebhookResult> {
  if (!UUID.test(input.connectionId)) return { http: 404, outcome: "unknown_connection" };
  const { data: row, error } = await db
    .from("store_payment_connections")
    .select(COLUMNS)
    .eq("id", input.connectionId)
    .eq("provider", "pagarme")
    .maybeSingle();
  if (error) return { http: 503, outcome: "db_error" };
  if (!row) return { http: 404, outcome: "unknown_connection" };
  const connection = row as ConnectionRow;
  let account;
  try {
    account = pagarmeAccountFrom(credentialsOf(connection, env));
  } catch {
    return { http: 503, outcome: "credentials_unavailable" };
  }
  if (!account || !safeEqual(input.token, account.webhookToken))
    return { http: 401, outcome: "bad_token" };

  const stoneOrderId = stoneOrderIdFrom(input.body);
  if (!stoneOrderId) return { http: 200, outcome: "ignored" };

  let stoneOrder: unknown;
  try {
    stoneOrder = await apiFor(account.secretKey)(`/orders/${encodeURIComponent(stoneOrderId)}`);
  } catch {
    return { http: 502, outcome: "provider_unavailable" };
  }
  const code = (stoneOrder as { code?: unknown } | null)?.code;
  if (typeof code !== "string" || !UUID.test(code)) return { http: 200, outcome: "unknown_order" };

  const { data: order, error: orderError } = await db
    .from("orders")
    .select("id,store_id,total,provider,payment_connection_id")
    .eq("id", code)
    .maybeSingle();
  if (orderError) return { http: 503, outcome: "db_error" };
  if (
    !order ||
    order.provider !== "pagarme" ||
    order.payment_connection_id !== connection.id ||
    order.store_id !== connection.store_id
  )
    return { http: 200, outcome: "order_not_from_connection" };

  const check = checkStoneOrder(stoneOrder, { orderId: order.id, total: Number(order.total) });
  if (!check.ok) return { http: 200, outcome: check.reason };

  const { data: status, error: applyError } = await db.rpc("apply_payment_status", {
    p_order_id: order.id,
    p_provider: "pagarme",
    p_charge_id: check.chargeId,
    p_status: check.status,
    p_event_id: `pagarme:${stoneOrderId}:${check.status}`,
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
