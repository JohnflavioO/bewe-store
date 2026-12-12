import { createInfinitePayCheckout } from "./infinitepay";
import { infinitePayConfigFrom, type PaymentPlatformEnv } from "./infinitepay-config";
import { createStoreCheckout } from "./pagarmeStore";
import type { ResolvedAccount } from "./storeConnections";

type CheckoutInput = Parameters<typeof createInfinitePayCheckout>[1] & {
  customer?: { name: string; email: string; phone: string; document?: string };
};
export interface CheckoutProvider {
  name: "infinitepay" | "pagarme";
  /** Conexão da loja usada (null só na transição da Bewê, antes da migração). */
  connectionId: string | null;
  createCheckout(input: CheckoutInput): Promise<string>;
}

/**
 * Checkout com a conta da LOJA do pedido. Recebe a conta já resolvida pela conexão da loja
 * (storeConnections); não lê variáveis do servidor e nunca cai em outra conta.
 */
export function checkoutFor(
  platform: PaymentPlatformEnv,
  resolved: ResolvedAccount,
): CheckoutProvider {
  if (resolved.provider === "pagarme") {
    const { secretKey } = resolved.account;
    const methods = resolved.methods;
    return {
      name: "pagarme",
      connectionId: resolved.connectionId,
      createCheckout: (input) =>
        createStoreCheckout(
          secretKey,
          { ...input, successUrl: `${platform.appBaseUrl}/meus-pedidos` },
          methods,
        ),
    };
  }
  const config = infinitePayConfigFrom(platform, resolved.account);
  return {
    name: "infinitepay",
    connectionId: resolved.connectionId,
    createCheckout: (input) => createInfinitePayCheckout(config, input),
  };
}
