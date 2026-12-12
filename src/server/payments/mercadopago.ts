import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { currentKey } from "./credentials";

/**
 * Mercado Pago da LOJA por OAuth: um único app da Shopconect; cada lojista entra na própria
 * conta do Mercado Pago e autoriza. O token fica com a conexão da loja (criptografado), as
 * vendas caem na conta do lojista e a Shopconect não recebe nada (sem split).
 */
type Env = Record<string, string | undefined>;
type Json = Record<string, unknown>;

export const MP_API = "https://api.mercadopago.com";
export const MP_AUTH = "https://auth.mercadopago.com.br/authorization";

/** App da Shopconect no Mercado Pago (variáveis só do servidor). */
export function mercadoPagoApp(env: Env = process.env) {
  const clientId = env["MERCADOPAGO_CLIENT_ID"] ?? "";
  const clientSecret = env["MERCADOPAGO_CLIENT_SECRET"] ?? "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, webhookSecret: env["MERCADOPAGO_WEBHOOK_SECRET"] ?? "" };
}
export type MercadoPagoApp = NonNullable<ReturnType<typeof mercadoPagoApp>>;

export const mpRedirectUri = (appBaseUrl: string) =>
  `${appBaseUrl}/api/public/mercadopago/callback`;
export const mpWebhookUrl = (appBaseUrl: string, connectionId: string) =>
  `${appBaseUrl}/api/public/mercadopago/${connectionId}`;

/* ---------- state assinado: liga a volta do Mercado Pago à loja e a quem clicou ---------- */

const b64url = (b: Buffer) => b.toString("base64url");
function stateKey(env: Env) {
  return createHmac("sha256", currentKey(env).key).update("mercadopago-oauth-state").digest();
}

export function signState(
  input: { storeId: string; actorId: string },
  env: Env = process.env,
  now = Date.now(),
) {
  const payload = b64url(
    Buffer.from(
      JSON.stringify({
        s: input.storeId,
        a: input.actorId,
        n: randomBytes(12).toString("hex"),
        e: now + 10 * 60_000,
      }),
    ),
  );
  const sig = b64url(createHmac("sha256", stateKey(env)).update(payload).digest());
  return `${payload}.${sig}`;
}

export function readState(
  state: string,
  env: Env = process.env,
  now = Date.now(),
): { storeId: string; actorId: string } | null {
  const [payload, sig] = state.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", stateKey(env)).update(payload).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Json;
    if (typeof data["e"] !== "number" || data["e"] < now) return null;
    if (typeof data["s"] !== "string" || typeof data["a"] !== "string") return null;
    return { storeId: data["s"], actorId: data["a"] };
  } catch {
    return null;
  }
}

export function authorizeUrl(app: MercadoPagoApp, appBaseUrl: string, state: string) {
  const q = new URLSearchParams({
    client_id: app.clientId,
    response_type: "code",
    platform_id: "mp",
    state,
    redirect_uri: mpRedirectUri(appBaseUrl),
  });
  return `${MP_AUTH}?${q.toString()}`;
}

/* ---------------------------------- chamadas à API ---------------------------------- */

export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string = "",
  ) {
    super(message);
    this.name = "MercadoPagoError";
  }
}

async function call<T = Json>(
  path: string,
  init: { method?: string; token?: string; body?: unknown; idempotencyKey?: string },
  fetchImpl: typeof fetch,
): Promise<T> {
  const response = await fetchImpl(`${MP_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/json",
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.idempotencyKey ? { "x-idempotency-key": init.idempotencyKey } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : null,
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json().catch(() => null)) as Json | null;
  // Nunca repassa o corpo (pode ter dados do cliente ou token): só status e código.
  if (!response.ok)
    throw new MercadoPagoError(
      `mercadopago_http_${response.status}`,
      response.status,
      typeof data?.["error"] === "string" ? data["error"] : "",
    );
  return (data ?? {}) as T;
}

/** Credencial guardada (criptografada) na conexão da loja. */
export type MercadoPagoAccount = {
  accessToken: string;
  refreshToken: string;
  /** Quando o token de acesso vence (ms desde 1970). */
  expiresAt: number;
  userId: string;
  liveMode: boolean;
};

export const mpCredentials = (a: MercadoPagoAccount): Record<string, string> => ({
  access_token: a.accessToken,
  refresh_token: a.refreshToken,
  expires_at: String(a.expiresAt),
  user_id: a.userId,
  live_mode: a.liveMode ? "true" : "false",
});

export function mpAccountFrom(c: Record<string, string>): MercadoPagoAccount | null {
  const expiresAt = Number(c["expires_at"]);
  if (!c["access_token"] || !c["refresh_token"] || !Number.isFinite(expiresAt)) return null;
  return {
    accessToken: c["access_token"],
    refreshToken: c["refresh_token"],
    expiresAt,
    userId: c["user_id"] ?? "",
    liveMode: c["live_mode"] !== "false",
  };
}

function tokenToAccount(t: Json, now: number): MercadoPagoAccount {
  const accessToken = typeof t["access_token"] === "string" ? t["access_token"] : "";
  const refreshToken = typeof t["refresh_token"] === "string" ? t["refresh_token"] : "";
  if (!accessToken || !refreshToken) throw new MercadoPagoError("mercadopago_token_missing", 502);
  return {
    accessToken,
    refreshToken,
    expiresAt: now + Number(t["expires_in"] ?? 0) * 1000,
    userId: String(t["user_id"] ?? ""),
    // Token de teste começa com TEST-.
    liveMode: t["live_mode"] === false ? false : !accessToken.startsWith("TEST-"),
  };
}

export async function exchangeCode(
  app: MercadoPagoApp,
  appBaseUrl: string,
  code: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
) {
  const t = await call(
    "/oauth/token",
    {
      method: "POST",
      body: {
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: mpRedirectUri(appBaseUrl),
      },
    },
    fetchImpl,
  );
  return tokenToAccount(t, now);
}

export async function refreshAccount(
  app: MercadoPagoApp,
  account: MercadoPagoAccount,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
) {
  const t = await call(
    "/oauth/token",
    {
      method: "POST",
      body: {
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: "refresh_token",
        refresh_token: account.refreshToken,
      },
    },
    fetchImpl,
  );
  return tokenToAccount(t, now);
}

/** Nome ou e-mail da conta, para o lojista ver qual conta conectou. */
export async function accountLabel(accessToken: string, fetchImpl: typeof fetch = fetch) {
  try {
    const me = await call("/users/me", { token: accessToken }, fetchImpl);
    const email = typeof me["email"] === "string" ? me["email"] : "";
    const nick = typeof me["nickname"] === "string" ? me["nickname"] : "";
    return (email || nick).slice(0, 80);
  } catch {
    return "";
  }
}

/* ------------------------------------ checkout ------------------------------------ */

export type MpCheckoutInput = {
  orderId: string;
  items: { name: string; qty: number; unitPrice: number; lineTotal?: number | null }[];
  shippingAmount: number;
  expectedTotal: number;
  customer?: { name: string; email: string; phone: string; document?: string };
};

const cents = (r: number) => Math.round(r * 100);

/** Preferência do Checkout Pro só com as formas que a loja ligou ao Mercado Pago. */
export function buildPreference(
  input: MpCheckoutInput,
  methods: string[],
  urls: { appBaseUrl: string; connectionId: string },
) {
  const items = input.items.map((i) => ({
    title: (i.qty > 1 ? `${i.name} · ${i.qty} un.` : i.name).slice(0, 120),
    quantity: 1,
    unit_price: cents(i.lineTotal ?? i.unitPrice * i.qty) / 100,
    currency_id: "BRL",
  }));
  const total = cents(input.expectedTotal);
  const freight = total - items.reduce((s, i) => s + cents(i.unit_price), 0);
  if (!Number.isSafeInteger(total) || total <= 0 || freight < 0)
    throw new Error("mercadopago_order_total_mismatch");
  if (freight > 0)
    items.push({
      title: "Frete e entrega",
      quantity: 1,
      unit_price: freight / 100,
      currency_id: "BRL",
    });
  if (!methods.length) throw new Error("mercadopago_no_methods");

  // Tipos do Mercado Pago: credit_card/debit_card (cartão), bank_transfer (Pix), ticket (boleto).
  const excluded = [
    ...(methods.includes("credit_card") ? [] : ["credit_card", "debit_card", "prepaid_card"]),
    ...(methods.includes("pix") ? [] : ["bank_transfer"]),
    ...(methods.includes("boleto") ? [] : ["ticket", "atm"]),
  ];
  const doc = (input.customer?.document ?? "").replace(/\D/g, "");
  return {
    items,
    external_reference: input.orderId,
    notification_url: mpWebhookUrl(urls.appBaseUrl, urls.connectionId),
    back_urls: {
      success: `${urls.appBaseUrl}/meus-pedidos`,
      pending: `${urls.appBaseUrl}/meus-pedidos`,
      failure: `${urls.appBaseUrl}/meus-pedidos`,
    },
    auto_return: "approved",
    statement_descriptor: "LOJA",
    expires: true,
    expiration_date_to: new Date(Date.now() + 3 * 86400000).toISOString(),
    payment_methods: {
      excluded_payment_types: excluded.map((id) => ({ id })),
      installments: 6,
    },
    ...(input.customer?.email
      ? {
          payer: {
            name: input.customer.name,
            email: input.customer.email,
            ...(/^\d{11}$/.test(doc) ? { identification: { type: "CPF", number: doc } } : {}),
          },
        }
      : {}),
  };
}

export async function createPreference(
  accessToken: string,
  body: ReturnType<typeof buildPreference>,
  fetchImpl: typeof fetch = fetch,
) {
  const pref = await call(
    "/checkout/preferences",
    { method: "POST", token: accessToken, body, idempotencyKey: body.external_reference },
    fetchImpl,
  );
  const url = pref["init_point"];
  if (typeof url !== "string" || !/^https:\/\//i.test(url))
    throw new Error("mercadopago_init_point_missing");
  return url;
}

export async function getPayment(
  accessToken: string,
  paymentId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return call(`/v1/payments/${encodeURIComponent(paymentId)}`, { token: accessToken }, fetchImpl);
}

/* --------------------------------- aviso (webhook) --------------------------------- */

/** Id do pagamento no aviso: corpo {type:"payment", data:{id}} ou ?type=payment&data.id=. */
export function paymentIdFrom(body: unknown, url: URL): string | null {
  const b = (body ?? {}) as { type?: unknown; topic?: unknown; data?: { id?: unknown } };
  const type = b.type ?? b.topic ?? url.searchParams.get("type") ?? url.searchParams.get("topic");
  if (type !== "payment") return null;
  const id = b.data?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id");
  const value = typeof id === "number" ? String(id) : typeof id === "string" ? id : "";
  return /^\d{1,30}$/.test(value) ? value : null;
}

/**
 * Assinatura do aviso (x-signature: ts=...,v1=...), quando a Shopconect cadastrou o segredo do
 * app. Mesmo assim o pagamento sempre é consultado na API antes de valer.
 */
export function validSignature(
  secret: string,
  headers: { signature: string | null; requestId: string | null },
  dataId: string,
) {
  if (!secret) return true;
  const parts = Object.fromEntries(
    (headers.signature ?? "").split(",").map((p) => p.trim().split("=") as [string, string]),
  );
  const ts = parts["ts"];
  const v1 = parts["v1"];
  if (!ts || !v1) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${headers.requestId ?? ""};ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  return expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}

export type MpPaymentCheck =
  | { ok: true; status: "paid" | "failed" | "canceled" | "refunded" | "pending"; amount: number }
  | { ok: false; reason: string };

/** Confere o pagamento CONSULTADO: pedido certo, real (BRL) e valor exato. */
export function checkPayment(
  payment: unknown,
  expected: { orderId: string; total: number },
): MpPaymentCheck {
  const p = (payment ?? {}) as Json;
  if (p["external_reference"] !== expected.orderId) return { ok: false, reason: "wrong_order" };
  if (p["currency_id"] !== "BRL") return { ok: false, reason: "wrong_currency" };
  if (cents(Number(p["transaction_amount"])) !== cents(expected.total))
    return { ok: false, reason: "amount_mismatch" };
  const s = p["status"];
  const status =
    s === "approved"
      ? "paid"
      : s === "rejected"
        ? "failed"
        : s === "cancelled"
          ? "canceled"
          : s === "refunded" || s === "charged_back"
            ? "refunded"
            : s === "pending" || s === "in_process" || s === "authorized"
              ? "pending"
              : null;
  if (!status) return { ok: false, reason: "unknown_status" };
  return { ok: true, status, amount: expected.total };
}
