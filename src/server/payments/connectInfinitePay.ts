import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptCredentials } from "./credentials";
import { createInfinitePayCheckout } from "./infinitepay";
import { normalizeInfiniteTag, type PaymentPlatformEnv } from "./infinitepay-config";

type Env = Record<string, string | undefined>;

export type ConnectResult =
  | { ok: true; connectionId: string; accountLabel: string; testUrl: string }
  | { ok: false; reason: "invalid_tag" | "checkout_not_enabled" | "save_failed" };

/**
 * O próprio lojista conecta a InfinitePay dele só com a InfiniteTag. Ninguém da Shopconect
 * participa e nenhuma chave é pedida.
 *
 * Antes de gravar, cria um link real de R$ 1,00 na conta informada: se a InfinitePay recusar,
 * a tag não existe ou o checkout dela não está habilitado, e nada é gravado. O mesmo link é o
 * teste de R$ 1,00 que o lojista paga para ver o dinheiro cair na conta dele.
 *
 * Ao conectar, Pix e cartão passam a usar esta conexão (um provedor por forma de pagamento);
 * a conexão anterior da InfinitePay, se houver, fica marcada como substituída.
 */
export async function connectInfinitePay(
  db: SupabaseClient,
  input: { storeId: string; actorId: string; tag: string },
  platform: PaymentPlatformEnv,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<ConnectResult> {
  const handle = normalizeInfiniteTag(input.tag);
  if (!handle) return { ok: false, reason: "invalid_tag" };
  const connectionId = crypto.randomUUID();

  let testUrl: string;
  try {
    testUrl = await createInfinitePayCheckout(
      { ...platform, handle },
      {
        orderId: `teste-${connectionId}`,
        items: [{ name: "Teste de conexão Shopconect", qty: 1, unitPrice: 1 }],
        shippingAmount: 0,
        expectedTotal: 1,
      },
      fetchImpl,
    );
  } catch {
    return { ok: false, reason: "checkout_not_enabled" };
  }

  const encrypted = encryptCredentials(
    { handle },
    { connectionId, storeId: input.storeId, provider: "infinitepay" },
    env,
  );
  const accountLabel = `$${handle}`;
  const { error } = await db.rpc("store_payment_connect", {
    p_store: input.storeId,
    p_provider: "infinitepay",
    p_environment: "production",
    p_id: connectionId,
    p_account_label: accountLabel,
    p_secret_last4: "",
    p_ciphertext: encrypted.ciphertext,
    p_iv: encrypted.iv,
    p_tag: encrypted.tag,
    p_key_version: encrypted.keyVersion,
    p_actor: input.actorId,
  });
  if (error) return { ok: false, reason: "save_failed" };
  for (const method of ["pix", "credit_card"]) {
    const { error: methodError } = await db.rpc("store_payment_set_method", {
      p_store: input.storeId,
      p_method: method,
      p_connection: connectionId,
      p_actor: input.actorId,
    });
    if (methodError) return { ok: false, reason: "save_failed" };
  }
  return { ok: true, connectionId, accountLabel, testUrl };
}
