import { createClient } from "@supabase/supabase-js";
import { createPagarme } from "./pagarme";
import type { OrdersDb } from "./types";

/**
 * Adaptador Pagar.me das LOJAS. Não lê mais variáveis do servidor (eram a conta da Bewê):
 * no PR 4 a chave virá da conexão de cada loja (store_payment_connections).
 */
export type StorePagarmeConfig = { secretKey: string; supabaseUrl: string; serviceKey: string };

export function buildDeps(c: StorePagarmeConfig) {
  const sb = createClient(c.supabaseUrl, c.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw Object.assign(new Error("db"), { code: error.code });
    return data;
  };
  const db: OrdersDb = {
    applyPaymentStatus: async (a) =>
      (await rpc("apply_payment_status", {
        p_order_id: a.orderId,
        p_provider: a.provider,
        p_charge_id: a.chargeId,
        p_status: a.status,
        p_event_id: a.eventId,
        p_amount: a.amount,
      })) as string,
    claimRefund: async (lease) => {
      const rows = (await rpc("claim_refund", { p_lease_seconds: lease })) as
        | {
            order_id: string;
            provider_charge_id: string;
            refund_idempotency_key: string;
            attempt: number;
          }[]
        | null;
      const r = rows?.[0];
      return r
        ? {
            orderId: r.order_id,
            chargeId: r.provider_charge_id,
            idempotencyKey: r.refund_idempotency_key,
            attempt: r.attempt,
          }
        : null;
    },
    recordRefundFailure: async (orderId, error) => {
      await rpc("record_refund_failure", { p_order_id: orderId, p_error: error });
    },
  };
  return { db, provider: createPagarme(c.secretKey) };
}
