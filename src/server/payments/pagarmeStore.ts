import { createPagarmeClient, isTestKey, type PagarmeRequest } from "@/server/billing/pagarme";

/**
 * Stone/Pagar.me da LOJA: o consumidor paga na página da Stone, com a chave secreta do próprio
 * lojista, e o dinheiro cai na conta dele. Mesmo tipo de link que a Central já usa
 * (/paymentlinks, type "order"), com order_code = id do pedido da loja.
 */
type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === "object" && v !== null;
const cents = (reais: number) => Math.round(reais * 100);

export const PAGARME_METHODS = ["pix", "credit_card", "boleto"] as const;
export type PagarmeMethod = (typeof PAGARME_METHODS)[number];

export const pagarmeEnvironment = (secretKey: string) =>
  isTestKey(secretKey) ? ("test" as const) : ("production" as const);

export type StoreCheckoutInput = {
  orderId: string;
  items: { name: string; qty: number; unitPrice: number; lineTotal?: number | null }[];
  shippingAmount: number;
  expectedTotal: number;
  customer?: { name: string; email: string; phone: string; document?: string };
  successUrl: string;
};

/** Corpo do link de pagamento. Confere que itens + frete = total do pedido. */
export function buildStoreLink(input: StoreCheckoutInput, methods: string[]) {
  const accepted = PAGARME_METHODS.filter((m) => methods.includes(m));
  if (!accepted.length) throw new Error("pagarme_no_methods");
  const items = input.items.map((item) => ({
    name: (item.qty > 1 ? `${item.name} · ${item.qty} un.` : item.name).slice(0, 64),
    amount: cents(item.lineTotal ?? item.unitPrice * item.qty),
    quantity: 1,
    default_quantity: 1,
  }));
  const total = cents(input.expectedTotal);
  const freight = total - items.reduce((s, i) => s + i.amount, 0);
  if (!Number.isSafeInteger(total) || total <= 0 || freight < 0)
    throw new Error("pagarme_order_total_mismatch");
  if (freight > 0)
    items.push({ name: "Frete e entrega", amount: freight, quantity: 1, default_quantity: 1 });
  if (items.some((i) => !Number.isSafeInteger(i.amount) || i.amount <= 0))
    throw new Error("pagarme_invalid_items");

  const document = (input.customer?.document ?? "").replace(/\D/g, "");
  return {
    name: `Pedido ${input.orderId.slice(0, 8).toUpperCase()}`,
    type: "order",
    order_code: input.orderId,
    max_paid_sessions: 1,
    expires_in: 24 * 60,
    payment_settings: {
      accepted_payment_methods: accepted,
      ...(accepted.includes("credit_card")
        ? {
            credit_card_settings: {
              operation_type: "auth_and_capture",
              // Até 6x sem juros: o total é o mesmo em qualquer parcela.
              installments: [1, 2, 3, 4, 5, 6].map((number) => ({ number, total })),
            },
          }
        : {}),
      ...(accepted.includes("pix") ? { pix_settings: { expires_in: 24 * 60 * 60 } } : {}),
      ...(accepted.includes("boleto") ? { boleto_settings: { due_in: 3 } } : {}),
    },
    cart_settings: { items },
    ...(input.customer?.name
      ? {
          customer_settings: {
            customer: {
              name: input.customer.name.slice(0, 64),
              ...(input.customer.email ? { email: input.customer.email.slice(0, 64) } : {}),
              ...(/^(\d{11}|\d{14})$/.test(document)
                ? document.length === 11
                  ? { document, document_type: "CPF", type: "individual" }
                  : { document, document_type: "CNPJ", type: "company" }
                : {}),
            },
          },
        }
      : {}),
    flow_settings: { success_url: input.successUrl },
  };
}

export async function createStoreCheckout(
  secretKey: string,
  input: StoreCheckoutInput,
  methods: string[],
  api: PagarmeRequest = createPagarmeClient(secretKey),
) {
  const link = await api<{ id?: string; url?: string }>("/paymentlinks", {
    method: "POST",
    body: buildStoreLink(input, methods),
  });
  if (!link.url || !/^https:\/\//i.test(link.url)) throw new Error("pagarme_link_missing");
  return link.url;
}

/** Id do pedido da Stone citado no aviso (order.* traz o pedido; charge.* traz a cobrança). */
export function stoneOrderIdFrom(body: unknown): string | null {
  if (!isRecord(body) || !isRecord(body["data"])) return null;
  const data = body["data"];
  const direct = typeof data["id"] === "string" && data["id"].startsWith("or_") ? data["id"] : null;
  const nested =
    isRecord(data["order"]) && typeof data["order"]["id"] === "string" ? data["order"]["id"] : null;
  const id = direct ?? nested;
  return id && /^or_[A-Za-z0-9]{8,64}$/.test(id) ? id : null;
}

export type StoneOrderCheck =
  | { ok: true; status: "paid" | "canceled" | "failed"; chargeId: string; amount: number }
  | { ok: false; reason: string };

/**
 * Confere o pedido CONSULTADO na Stone (nunca o conteúdo do aviso): código = id do pedido da
 * loja e valor = total do pedido. Só então devolve o status para gravar.
 */
export function checkStoneOrder(
  order: unknown,
  expected: { orderId: string; total: number },
): StoneOrderCheck {
  if (!isRecord(order)) return { ok: false, reason: "invalid_order" };
  if (order["code"] !== expected.orderId) return { ok: false, reason: "code_mismatch" };
  if (Number(order["amount"]) !== cents(expected.total))
    return { ok: false, reason: "amount_mismatch" };
  const status = order["status"];
  const normalized =
    status === "paid"
      ? "paid"
      : status === "canceled"
        ? "canceled"
        : status === "failed"
          ? "failed"
          : null;
  if (!normalized) return { ok: false, reason: "not_final" };
  const charges = Array.isArray(order["charges"]) ? order["charges"] : [];
  const charge =
    charges.find((c) => isRecord(c) && c["status"] === "paid") ?? charges[charges.length - 1];
  const chargeId = isRecord(charge) && typeof charge["id"] === "string" ? charge["id"] : "";
  if (!chargeId) return { ok: false, reason: "no_charge" };
  return { ok: true, status: normalized, chargeId, amount: expected.total };
}
