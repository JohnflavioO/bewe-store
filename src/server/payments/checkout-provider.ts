import { createInfinitePayCheckout } from "./infinitepay";
import { infinitePayConfigFrom, type PaymentPlatformEnv } from "./infinitepay-config";
import type { ResolvedAccount } from "./storeConnections";

type CheckoutInput = Parameters<typeof createInfinitePayCheckout>[1];
export interface CheckoutProvider {
  name: "infinitepay";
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
  const config = infinitePayConfigFrom(platform, resolved.account);
  return {
    name: resolved.provider,
    connectionId: resolved.connectionId,
    createCheckout: (input) => createInfinitePayCheckout(config, input),
  };
}
