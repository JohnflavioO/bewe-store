export const INFINITEPAY_BASE = "https://api.checkout.infinitepay.io";

export type InfinitePayConfig = {
  /** Opcional: sem ela, o link é criado só com a InfiniteTag (handle). */
  apiKey?: string;
  handle: string;
  appBaseUrl: string;
  supabaseUrl: string;
  serviceRoleKey: string;
};

type CheckoutItem = { quantity: number; price: number; description: string };
type CheckoutPayload = {
  handle: string;
  order_nsu: string;
  items: CheckoutItem[];
  redirect_url: string;
  webhook_url: string;
  customer?: { name: string; email: string; phone_number: string };
  address?: {
    cep: string;
    street: string;
    number: string;
    neighborhood: string;
    city: string;
    state: string;
    complement?: string;
  };
  options?: {
    single_payment: true;
    assured_installments: 6;
    require_delivery_address: false;
    payment_methods_enabled: ["credit_card", "pix"];
    valid_until: string;
  };
};

async function requestJson(
  path: string,
  apiKey: string | undefined,
  payload: unknown,
  fetchImpl: typeof fetch = fetch,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetchImpl(`${INFINITEPAY_BASE}${path}`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { "X-Api-Key": apiKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`infinitepay_http_${response.status}`);
    if (!data || typeof data !== "object") throw new Error("infinitepay_invalid_response");
    return data as Record<string, unknown>;
  } finally {
    clearTimeout(timeout);
  }
}

export async function createInfinitePayCheckout(
  config: InfinitePayConfig,
  input: {
    orderId: string;
    items: { name: string; qty: number; unitPrice: number; lineTotal?: number | null }[];
    shippingAmount: number;
    expectedTotal: number;
    customer?: { name: string; email: string; phone: string };
    address?: {
      cep: string;
      street: string;
      number: string;
      district: string;
      city: string;
      state: string;
      complement?: string;
    };
  },
  fetchImpl: typeof fetch = fetch,
) {
  const items: CheckoutItem[] = input.items.map((item) => ({
    quantity: 1,
    price: Math.round((item.lineTotal ?? item.unitPrice * item.qty) * 100),
    description: (item.qty > 1 ? `${item.name} · ${item.qty} un.` : item.name).slice(0, 120),
  }));
  const productSubtotalCents = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const expectedTotalCents = Math.round(input.expectedTotal * 100);
  // Deriva o frete do total efetivamente gravado no pedido para impedir que
  // uma divergência no campo shipping_amount gere cobrança apenas do subtotal.
  const freightCents = expectedTotalCents - productSubtotalCents;
  if (!Number.isSafeInteger(expectedTotalCents) || expectedTotalCents <= 0 || freightCents < 0) {
    throw new Error("infinitepay_order_total_mismatch");
  }
  if (freightCents > 0) {
    items.push({ quantity: 1, price: freightCents, description: "Frete e entrega" });
  }
  const checkoutTotalCents = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  if (checkoutTotalCents !== expectedTotalCents)
    throw new Error("infinitepay_checkout_total_mismatch");
  if (
    !items.length ||
    items.some(
      (i) =>
        !Number.isInteger(i.price) ||
        i.price <= 0 ||
        !Number.isInteger(i.quantity) ||
        i.quantity < 1,
    )
  ) {
    throw new Error("infinitepay_invalid_order_items");
  }
  const payload: CheckoutPayload = {
    handle: config.handle,
    order_nsu: input.orderId,
    items,
    redirect_url: `${config.appBaseUrl}/pagamento-retorno`,
    webhook_url: `${config.appBaseUrl}/api/public/infinitepay-webhook`,
  };
  // As opções exigem a chave da conta (X-Api-Key). Só com a InfiniteTag, o link usa o padrão
  // da conta do lojista.
  if (config.apiKey)
    payload.options = {
      single_payment: true,
      // Limite comercial: até 6 parcelas sem juros.
      assured_installments: 6,
      require_delivery_address: false,
      payment_methods_enabled: ["credit_card", "pix"],
      valid_until: new Date(Date.now() + 7 * 86400000).toISOString(),
    };
  if (input.customer?.name && input.customer.email && input.customer.phone) {
    payload.customer = {
      name: input.customer.name,
      email: input.customer.email,
      phone_number: input.customer.phone,
    };
  }
  if (
    input.address?.cep &&
    input.address.street &&
    input.address.number &&
    input.address.district
  ) {
    payload.address = {
      cep: input.address.cep.replace(/\D/g, ""),
      street: input.address.street,
      number: input.address.number,
      neighborhood: input.address.district,
      city: input.address.city,
      state: input.address.state,
      ...(input.address.complement ? { complement: input.address.complement } : {}),
    };
  }
  const response = await requestJson("/links", config.apiKey, payload, fetchImpl);
  const checkoutUrl = [response["url"], response["checkout_url"], response["payment_url"]].find(
    (v): v is string => typeof v === "string" && /^https:\/\//i.test(v),
  );
  if (!checkoutUrl) throw new Error("infinitepay_checkout_url_missing");
  return checkoutUrl;
}

export type InfinitePayVerifiedPayment = {
  orderNsu: string;
  transactionNsu: string;
  invoiceSlug: string;
  amount: number;
  paidAmount: number;
  installments: number;
  captureMethod: "pix" | "credit_card" | null;
  paid: boolean;
};

export async function verifyInfinitePayPayment(
  config: InfinitePayConfig,
  input: { orderNsu: string; transactionNsu: string; invoiceSlug: string },
  fetchImpl: typeof fetch = fetch,
): Promise<InfinitePayVerifiedPayment> {
  const response = await requestJson(
    "/payment_check",
    config.apiKey,
    {
      handle: config.handle,
      order_nsu: input.orderNsu,
      transaction_nsu: input.transactionNsu,
      slug: input.invoiceSlug,
    },
    fetchImpl,
  );
  const capture = response["capture_method"];
  return {
    orderNsu: input.orderNsu,
    transactionNsu: input.transactionNsu,
    invoiceSlug: input.invoiceSlug,
    amount: Number(response["amount"] ?? 0),
    paidAmount: Number(response["paid_amount"] ?? 0),
    installments: Number(response["installments"] ?? 0),
    captureMethod: capture === "pix" || capture === "credit_card" ? capture : null,
    paid: response["success"] === true && response["paid"] === true,
  };
}
