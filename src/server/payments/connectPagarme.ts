import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createPagarmeClient,
  PagarmeError,
  validateSecretKey,
  type PagarmeRequest,
} from "@/server/billing/pagarme";
import { encryptCredentials, last4 } from "./credentials";
import type { PaymentPlatformEnv } from "./infinitepay-config";
import { createStoreCheckout, PAGARME_METHODS, pagarmeEnvironment } from "./pagarmeStore";

type Env = Record<string, string | undefined>;

export const stoneWebhookUrl = (appBaseUrl: string, connectionId: string, token: string) =>
  `${appBaseUrl}/api/public/pagarme/${connectionId}/${token}`;

export type PagarmeConnectResult =
  | {
      ok: true;
      connectionId: string;
      environment: "test" | "production";
      last4: string;
      webhookUrl: string;
      testUrl: string;
    }
  | { ok: false; error: string; status: number };

/**
 * O lojista conecta a Stone/Pagar.me dele colando a chave secreta. Na hora: confere o formato,
 * testa a chave na Stone e cria um link real de R$ 1,00 com as formas escolhidas (o mesmo link
 * é o teste de pagamento). Só então grava a chave criptografada. Chave de teste (sk_test_)
 * fica marcada como Teste e nunca recebe venda de verdade.
 */
export async function connectPagarme(
  db: SupabaseClient,
  input: { storeId: string; actorId: string; secretKey: string; methods: string[] },
  platform: PaymentPlatformEnv,
  env: Env = process.env,
  apiFor: (key: string) => PagarmeRequest = (k) => createPagarmeClient(k),
): Promise<PagarmeConnectResult> {
  const secretKey = input.secretKey.trim();
  const invalid = validateSecretKey(secretKey);
  if (invalid) return { ok: false, error: invalid, status: 400 };
  const methods = PAGARME_METHODS.filter((m) => input.methods.includes(m));
  if (!methods.length)
    return { ok: false, error: "Escolha pelo menos uma forma de pagamento.", status: 400 };

  const api = apiFor(secretKey);
  let testUrl: string;
  try {
    // Testa a chave sem mudar nada na Stone.
    await api("/customers?size=1");
    testUrl = await createStoreCheckout(
      secretKey,
      {
        orderId: `TESTE-${crypto.randomUUID()}`,
        items: [{ name: "Teste de conexão Shopconect", qty: 1, unitPrice: 1 }],
        shippingAmount: 0,
        expectedTotal: 1,
        successUrl: `${platform.appBaseUrl}/admin`,
      },
      methods,
      api,
    );
  } catch (e) {
    const status = e instanceof PagarmeError ? e.status : 0;
    return {
      ok: false,
      status: 400,
      error:
        status === 401
          ? "A Stone recusou a chave. Copie de novo a chave secreta no painel da Pagar.me."
          : e instanceof PagarmeError
            ? `A Stone não aceitou: ${e.message}`
            : "Não foi possível falar com a Stone agora. Tente de novo.",
    };
  }

  const connectionId = crypto.randomUUID();
  const webhookToken = randomBytes(24).toString("hex");
  const environment = pagarmeEnvironment(secretKey);
  const encrypted = encryptCredentials(
    { secret_key: secretKey, webhook_token: webhookToken },
    { connectionId, storeId: input.storeId, provider: "pagarme" },
    env,
  );
  const { error } = await db.rpc("store_payment_connect", {
    p_store: input.storeId,
    p_provider: "pagarme",
    p_environment: environment,
    p_id: connectionId,
    p_account_label: "Stone / Pagar.me",
    p_secret_last4: last4(secretKey),
    p_ciphertext: encrypted.ciphertext,
    p_iv: encrypted.iv,
    p_tag: encrypted.tag,
    p_key_version: encrypted.keyVersion,
    p_actor: input.actorId,
  });
  if (error) return { ok: false, error: "Não foi possível salvar. Tente de novo.", status: 503 };
  // Só a chave de produção atende o checkout (um provedor por forma de pagamento).
  if (environment === "production")
    for (const method of methods) {
      const { error: methodError } = await db.rpc("store_payment_set_method", {
        p_store: input.storeId,
        p_method: method,
        p_connection: connectionId,
        p_actor: input.actorId,
      });
      if (methodError)
        return { ok: false, error: "Não foi possível ligar as formas de pagamento.", status: 503 };
    }
  return {
    ok: true,
    connectionId,
    environment,
    last4: last4(secretKey),
    webhookUrl: stoneWebhookUrl(platform.appBaseUrl, connectionId, webhookToken),
    testUrl,
  };
}
