// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PagarmeError, type PagarmeRequest } from "@/server/billing/pagarme";
import { buildStoreLink, checkStoneOrder, stoneOrderIdFrom } from "./pagarmeStore";
import { connectPagarme } from "./connectPagarme";
import { handleStoneWebhook } from "./pagarmeWebhook";
import { encryptCredentials } from "./credentials";
import { resolveCheckoutAccount, type ConnectionRow } from "./storeConnections";

const ENV = { PAYMENT_CREDENTIALS_KEY: randomBytes(32).toString("base64") };
const PLATFORM = { appBaseUrl: "https://loja.test", supabaseUrl: "x", serviceRoleKey: "x" };
const STORE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORDER = "11111111-1111-4111-8111-111111111111";
const TOKEN = "t".repeat(48);

function stoneRow(
  storeId = STORE,
  environment: "test" | "production" = "production",
): ConnectionRow {
  const id = crypto.randomUUID();
  const enc = encryptCredentials(
    { secret_key: "sk_live_abcdefghijklmnop", webhook_token: TOKEN },
    { connectionId: id, storeId, provider: "pagarme" },
    ENV,
  );
  return {
    id,
    store_id: storeId,
    provider: "pagarme",
    environment,
    status: "active",
    credentials_ciphertext: enc.ciphertext,
    credentials_iv: enc.iv,
    credentials_tag: enc.tag,
    credentials_key_version: enc.keyVersion,
  };
}

/** Banco de mentira com tabelas em memória e registro das RPCs. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const rows = () =>
        (table === "store_payment_methods"
          ? (tables[table] ?? []).map((m) => ({
              ...m,
              connection: (tables["store_payment_connections"] ?? []).find(
                (c) => c["id"] === m["connection_id"],
              ),
            }))
          : (tables[table] ?? [])
        ).filter((r) => filters.every(([k, v]) => r[k] === v));
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        in: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (v: unknown) => void) =>
          resolve({ data: rows(), count: rows().length, error: null }),
      };
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: fn === "apply_payment_status" ? "paid" : null, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const paidStoneOrder = (code = ORDER, amount = 15990) => ({
  id: "or_abcdefgh12",
  code,
  amount,
  status: "paid",
  charges: [{ id: "ch_abcdefgh12", status: "paid" }],
});

describe("link de pagamento da Stone para a loja", () => {
  const base = {
    orderId: ORDER,
    items: [{ name: "Vestido", qty: 2, unitPrice: 70 }],
    shippingAmount: 19.9,
    expectedTotal: 159.9,
    customer: { name: "Ana", email: "a@x.test", phone: "+5511", document: "123.456.789-09" },
    successUrl: "https://loja.test/meus-pedidos",
  };
  it("só as formas escolhidas, com frete e o total exato do pedido", () => {
    const body = buildStoreLink(base, ["pix", "credit_card"]);
    expect(body.order_code).toBe(ORDER);
    expect(body.payment_settings.accepted_payment_methods).toEqual(["pix", "credit_card"]);
    expect(body.payment_settings).not.toHaveProperty("boleto_settings");
    expect(body.cart_settings.items.reduce((s, i) => s + i.amount, 0)).toBe(15990);
    expect(body.customer_settings?.customer).toMatchObject({
      document: "12345678909",
      type: "individual",
    });
  });
  it("total menor que os produtos é recusado", () => {
    expect(() => buildStoreLink({ ...base, expectedTotal: 100 }, ["pix"])).toThrow(/mismatch/);
  });
  it("lê o pedido da Stone do aviso order.* e charge.*", () => {
    expect(stoneOrderIdFrom({ data: { id: "or_abcdefgh12" } })).toBe("or_abcdefgh12");
    expect(stoneOrderIdFrom({ data: { id: "ch_x", order: { id: "or_abcdefgh12" } } })).toBe(
      "or_abcdefgh12",
    );
    expect(stoneOrderIdFrom({ data: { id: "or_../../x" } })).toBeNull();
  });
  it("confere código e valor do pedido consultado", () => {
    expect(checkStoneOrder(paidStoneOrder(), { orderId: ORDER, total: 159.9 })).toMatchObject({
      ok: true,
      status: "paid",
      chargeId: "ch_abcdefgh12",
    });
    expect(checkStoneOrder(paidStoneOrder(ORDER, 100), { orderId: ORDER, total: 159.9 })).toEqual({
      ok: false,
      reason: "amount_mismatch",
    });
  });
});

describe("aviso da Stone por conexão", () => {
  const setup = (orderOverrides: Record<string, unknown> = {}) => {
    const row = stoneRow();
    const { client, calls } = fakeDb({
      store_payment_connections: [row],
      orders: [
        {
          id: ORDER,
          store_id: STORE,
          total: 159.9,
          provider: "pagarme",
          payment_connection_id: row.id,
          ...orderOverrides,
        },
      ],
    });
    const api = vi.fn(async () => paidStoneOrder()) as unknown as PagarmeRequest;
    return { row, client, calls, api };
  };
  const body = { id: "hook_1", type: "order.paid", data: { id: "or_abcdefgh12" } };

  it("token errado é recusado sem consultar a Stone", async () => {
    const { row, client, api } = setup();
    expect(
      await handleStoneWebhook(
        client,
        { connectionId: row.id, token: "x".repeat(48), body },
        ENV,
        () => api,
      ),
    ).toEqual({ http: 401, outcome: "bad_token" });
    expect(api).not.toHaveBeenCalled();
  });
  it("pedido pago e conferido é confirmado uma vez por evento", async () => {
    const { row, client, calls, api } = setup();
    const result = await handleStoneWebhook(
      client,
      { connectionId: row.id, token: TOKEN, body },
      ENV,
      () => api,
    );
    expect(result).toEqual({ http: 200, outcome: "paid" });
    expect(calls[0]).toMatchObject({
      fn: "apply_payment_status",
      args: { p_order_id: ORDER, p_provider: "pagarme", p_event_id: "pagarme:or_abcdefgh12:paid" },
    });
  });
  it("pedido feito com outra conexão ou de outra loja não é tocado", async () => {
    for (const o of [
      { payment_connection_id: crypto.randomUUID() },
      { store_id: OTHER },
      { provider: "infinitepay" },
    ]) {
      const { row, client, calls, api } = setup(o);
      expect(
        (
          await handleStoneWebhook(
            client,
            { connectionId: row.id, token: TOKEN, body },
            ENV,
            () => api,
          )
        ).outcome,
      ).toBe("order_not_from_connection");
      expect(calls).toEqual([]);
    }
  });
});

describe("conectar a Stone pelo painel", () => {
  const okApi = () =>
    vi.fn(async (path: string) =>
      path === "/paymentlinks"
        ? { id: "pl_1", url: "https://payment-link.stone.com.br/pl_1" }
        : { data: [] },
    ) as unknown as PagarmeRequest;

  it("chave pública é recusada antes de falar com a Stone", async () => {
    const { client, calls } = fakeDb({});
    const r = await connectPagarme(
      client,
      { storeId: STORE, actorId: "u", secretKey: "pk_abcdefghijklmnop", methods: ["pix"] },
      PLATFORM,
      ENV,
      okApi,
    );
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(calls).toEqual([]);
  });
  it("Stone recusa a chave: nada é gravado", async () => {
    const { client, calls } = fakeDb({});
    const failing = (async () => {
      throw new PagarmeError("x", 401);
    }) as unknown as PagarmeRequest;
    const r = await connectPagarme(
      client,
      { storeId: STORE, actorId: "u", secretKey: "sk_live_abcdefghijklmnop", methods: ["pix"] },
      PLATFORM,
      ENV,
      () => failing,
    );
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/recusou a chave/) });
    expect(calls).toEqual([]);
  });
  it("produção: grava criptografado, liga as formas escolhidas e devolve o endereço do aviso", async () => {
    const { client, calls } = fakeDb({});
    const r = await connectPagarme(
      client,
      {
        storeId: STORE,
        actorId: "u",
        secretKey: "sk_live_abcdefghijklmnop",
        methods: ["pix", "boleto", "x"],
      },
      PLATFORM,
      ENV,
      okApi,
    );
    expect(r).toMatchObject({ ok: true, environment: "production", last4: "mnop" });
    if (!r.ok) return;
    expect(r.webhookUrl).toMatch(
      new RegExp(`^https://loja.test/api/public/pagarme/${r.connectionId}/[0-9a-f]{48}$`),
    );
    expect(JSON.stringify(calls)).not.toContain("sk_live_abcdefghijklmnop");
    expect(
      calls.filter((c) => c.fn === "store_payment_set_method").map((c) => c.args["p_method"]),
    ).toEqual(["pix", "boleto"]);
  });
  it("chave de teste: conecta marcada como Teste e não atende o checkout", async () => {
    const { client, calls } = fakeDb({});
    const r = await connectPagarme(
      client,
      { storeId: STORE, actorId: "u", secretKey: "sk_test_abcdefghijklmnop", methods: ["pix"] },
      PLATFORM,
      ENV,
      okApi,
    );
    expect(r).toMatchObject({ ok: true, environment: "test" });
    expect(calls.map((c) => c.fn)).toEqual(["store_payment_connect"]);
  });
});

describe("checkout escolhe a conexão de produção da loja", () => {
  it("Stone de produção atende com as formas dela; de teste nunca vende", async () => {
    const prod = stoneRow();
    const test = stoneRow(STORE, "test");
    const { client } = fakeDb({
      store_payment_connections: [prod, test],
      store_payment_methods: [
        { store_id: STORE, method: "pix", connection_id: prod.id },
        { store_id: STORE, method: "boleto", connection_id: prod.id },
        { store_id: STORE, method: "credit_card", connection_id: test.id },
      ],
    });
    expect(await resolveCheckoutAccount(client, STORE, ENV)).toMatchObject({
      provider: "pagarme",
      connectionId: prod.id,
      methods: ["boleto", "pix"],
    });
    const onlyTest = fakeDb({
      store_payment_connections: [test],
      store_payment_methods: [{ store_id: STORE, method: "pix", connection_id: test.id }],
    });
    expect(await resolveCheckoutAccount(onlyTest.client, STORE, ENV)).toBeNull();
  });
});
