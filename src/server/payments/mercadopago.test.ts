// @vitest-environment node
import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptCredentials } from "./credentials";
import {
  authorizeUrl,
  buildPreference,
  checkPayment,
  mpCredentials,
  paymentIdFrom,
  readState,
  signState,
  validSignature,
  type MercadoPagoAccount,
} from "./mercadopago";
import { completeMpOAuth, freshMpAccount, handleMpWebhook } from "./mercadopagoStore";
import type { ConnectionRow } from "./storeConnections";

const ENV = { PAYMENT_CREDENTIALS_KEY: randomBytes(32).toString("base64") };
const APP = { clientId: "123", clientSecret: "segredo", webhookSecret: "" };
const STORE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ORDER = "11111111-1111-4111-8111-111111111111";
const DAY = 86400000;

const account = (over: Partial<MercadoPagoAccount> = {}): MercadoPagoAccount => ({
  accessToken: "APP_USR-token",
  refreshToken: "TG-refresh",
  expiresAt: Date.now() + 100 * DAY,
  userId: "42",
  liveMode: true,
  ...over,
});

function mpRow(a = account()): ConnectionRow {
  const id = crypto.randomUUID();
  const enc = encryptCredentials(
    mpCredentials(a),
    { connectionId: id, storeId: STORE, provider: "mercadopago" },
    ENV,
  );
  return {
    id,
    store_id: STORE,
    provider: "mercadopago",
    environment: "production",
    status: "active",
    credentials_ciphertext: enc.ciphertext,
    credentials_iv: enc.iv,
    credentials_tag: enc.tag,
    credentials_key_version: enc.keyVersion,
  };
}

function fakeDb(tables: Record<string, Record<string, unknown>[]> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      };
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: fn === "apply_payment_status" ? "paid" : true, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("autorização (OAuth)", () => {
  it("state assinado volta com a loja e quem clicou; alterado ou vencido não vale", () => {
    const s = signState({ storeId: STORE, actorId: "u1" }, ENV);
    expect(readState(s, ENV)).toEqual({ storeId: STORE, actorId: "u1" });
    const [p, sig] = s.split(".");
    const forged = Buffer.from(
      JSON.stringify({ s: "outra", a: "u1", n: "x", e: Date.now() + 1e6 }),
    ).toString("base64url");
    expect(readState(`${forged}.${sig}`, ENV)).toBeNull();
    expect(readState(`${p}.${sig}`, ENV, Date.now() + 11 * 60_000)).toBeNull();
  });
  it("link de autorização usa o app da Shopconect e volta para o callback", () => {
    const url = new URL(authorizeUrl(APP, "https://loja.test", "st"));
    expect(url.searchParams.get("client_id")).toBe("123");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://loja.test/api/public/mercadopago/callback",
    );
  });
  it("produção: grava criptografado e liga Pix, cartão e boleto", async () => {
    const { client, calls } = fakeDb();
    const fetchImpl = vi.fn(async (url: string) =>
      String(url).endsWith("/oauth/token")
        ? json({
            access_token: "APP_USR-abc",
            refresh_token: "TG-r",
            expires_in: 15552000,
            user_id: 7,
            live_mode: true,
          })
        : json({ email: "loja@x.test" }),
    ) as unknown as typeof fetch;
    const r = await completeMpOAuth(
      client,
      { code: "c", state: signState({ storeId: STORE, actorId: "u1" }, ENV) },
      APP,
      "https://loja.test",
      ENV,
      fetchImpl,
    );
    expect(r).toEqual({ ok: true, environment: "production" });
    expect(calls[0]).toMatchObject({
      fn: "store_payment_connect",
      args: { p_store: STORE, p_account_label: "loja@x.test", p_source: "oauth" },
    });
    expect(JSON.stringify(calls)).not.toContain("APP_USR-abc");
    expect(
      calls.filter((c) => c.fn === "store_payment_set_method").map((c) => c.args["p_method"]),
    ).toEqual(["pix", "credit_card", "boleto"]);
  });
  it("conta de teste conecta marcada como Teste e não vende", async () => {
    const { client, calls } = fakeDb();
    const fetchImpl = vi.fn(async () =>
      json({ access_token: "TEST-abc", refresh_token: "TG-r", expires_in: 100, live_mode: false }),
    ) as unknown as typeof fetch;
    const r = await completeMpOAuth(
      client,
      { code: "c", state: signState({ storeId: STORE, actorId: "u" }, ENV) },
      APP,
      "https://x",
      ENV,
      fetchImpl,
    );
    expect(r).toEqual({ ok: true, environment: "test" });
    expect(calls.map((c) => c.fn)).toEqual(["store_payment_connect"]);
  });
  it("sem state válido nada é gravado", async () => {
    const { client, calls } = fakeDb();
    expect(
      await completeMpOAuth(
        client,
        { code: "c", state: "x.y" },
        APP,
        "https://x",
        ENV,
        vi.fn() as unknown as typeof fetch,
      ),
    ).toEqual({ ok: false, reason: "bad_state" });
    expect(calls).toEqual([]);
  });
});

describe("renovação do token", () => {
  it("vence em menos de 7 dias: renova e grava na mesma conexão", async () => {
    const old = account({ expiresAt: Date.now() + DAY });
    const row = mpRow(old);
    const { client, calls } = fakeDb();
    const fetchImpl = vi.fn(async () =>
      json({ access_token: "APP_USR-novo", refresh_token: "TG-novo", expires_in: 15552000 }),
    ) as unknown as typeof fetch;
    const fresh = await freshMpAccount(client, row, old, APP, ENV, fetchImpl);
    expect(fresh?.accessToken).toBe("APP_USR-novo");
    expect(calls[0]).toMatchObject({
      fn: "store_payment_update_credentials",
      args: { p_connection: row.id },
    });
  });
  it("lojista tirou o acesso: conexão desligada, loja para de vender por ela", async () => {
    const old = account({ expiresAt: Date.now() + DAY });
    const row = mpRow(old);
    const { client, calls } = fakeDb();
    const fetchImpl = vi.fn(async () =>
      json({ error: "invalid_grant" }, 400),
    ) as unknown as typeof fetch;
    expect(await freshMpAccount(client, row, old, APP, ENV, fetchImpl)).toBeNull();
    expect(calls[0]).toMatchObject({ fn: "store_payment_revoked", args: { p_connection: row.id } });
  });
});

describe("checkout e aviso", () => {
  const input = {
    orderId: ORDER,
    items: [{ name: "Vestido", qty: 2, unitPrice: 70 }],
    shippingAmount: 19.9,
    expectedTotal: 159.9,
  };
  it("preferência só com as formas ligadas, total exato e aviso da conexão", () => {
    const p = buildPreference(input, ["pix"], {
      appBaseUrl: "https://loja.test",
      connectionId: "c1",
    });
    expect(p.external_reference).toBe(ORDER);
    expect(p.notification_url).toBe("https://loja.test/api/public/mercadopago/c1");
    expect(p.items.reduce((s, i) => s + Math.round(i.unit_price * 100), 0)).toBe(15990);
    const excluded = p.payment_methods.excluded_payment_types.map((x) => x.id);
    expect(excluded).toContain("credit_card");
    expect(excluded).toContain("ticket");
    expect(excluded).not.toContain("bank_transfer");
  });
  it("lê o id do pagamento do corpo ou da URL", () => {
    const u = new URL("https://x/?type=payment&data.id=123");
    expect(paymentIdFrom({ type: "payment", data: { id: "999" } }, new URL("https://x"))).toBe(
      "999",
    );
    expect(paymentIdFrom(null, u)).toBe("123");
    expect(
      paymentIdFrom({ type: "merchant_order", data: { id: "1" } }, new URL("https://x")),
    ).toBeNull();
  });
  it("assinatura do aviso confere quando o segredo está cadastrado", () => {
    const manifest = "id:123;request-id:r1;ts:1700;";
    const v1 = createHmac("sha256", "s3").update(manifest).digest("hex");
    expect(validSignature("s3", { signature: `ts=1700,v1=${v1}`, requestId: "r1" }, "123")).toBe(
      true,
    );
    expect(
      validSignature("s3", { signature: `ts=1700,v1=${"0".repeat(64)}`, requestId: "r1" }, "123"),
    ).toBe(false);
  });
  it("valor ou pedido diferente não confirma", () => {
    const pay = {
      external_reference: ORDER,
      currency_id: "BRL",
      transaction_amount: 159.9,
      status: "approved",
    };
    expect(checkPayment(pay, { orderId: ORDER, total: 159.9 })).toMatchObject({
      ok: true,
      status: "paid",
    });
    expect(
      checkPayment({ ...pay, transaction_amount: 1 }, { orderId: ORDER, total: 159.9 }),
    ).toEqual({ ok: false, reason: "amount_mismatch" });
  });
  it("aviso confirma só pedido feito com a mesma conexão", async () => {
    const row = mpRow();
    const pay = {
      external_reference: ORDER,
      currency_id: "BRL",
      transaction_amount: 159.9,
      status: "approved",
    };
    const fetchImpl = vi.fn(async () => json(pay)) as unknown as typeof fetch;
    const run = (order: Record<string, unknown>) => {
      const db = fakeDb({ store_payment_connections: [row], orders: [order] });
      return handleMpWebhook(
        db.client,
        {
          connectionId: row.id,
          body: { type: "payment", data: { id: "555" } },
          url: new URL("https://x"),
          signature: null,
          requestId: null,
        },
        APP,
        ENV,
        fetchImpl,
      ).then((r) => ({ r, calls: db.calls }));
    };
    const base = {
      id: ORDER,
      store_id: STORE,
      total: 159.9,
      provider: "mercadopago",
      payment_connection_id: row.id,
    };
    const ok = await run(base);
    expect(ok.r).toEqual({ http: 200, outcome: "paid" });
    expect(ok.calls[0]).toMatchObject({
      fn: "apply_payment_status",
      args: { p_event_id: "mercadopago:555:approved".replace("approved", "paid") },
    });
    const other = await run({ ...base, payment_connection_id: crypto.randomUUID() });
    expect(other.r.outcome).toBe("order_not_from_connection");
    expect(other.calls).toEqual([]);
  });
});
