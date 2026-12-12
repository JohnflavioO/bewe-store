// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptCredentials, encryptCredentials, last4 } from "./credentials";
import {
  BEWE_STORE_ID,
  resolveCheckoutAccount,
  resolveOrderAccount,
  type ConnectionRow,
} from "./storeConnections";
import { migrateBeweInfinitePay } from "./migrateLegacy";
import { getSecret } from "@/server/billing/context";

const KEY = randomBytes(32).toString("base64");
const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ENV = {
  PAYMENT_CREDENTIALS_KEY: KEY,
  // Variáveis antigas (conta da Bewê) presentes: nenhuma outra loja pode usá-las.
  INFINITEPAY_ENABLED: "true",
  INFINITEPAY_API_KEY: "inchk_bewe_antiga_1234",
  INFINITEPAY_HANDLE: "bewe",
};

function connection(
  storeId: string,
  status: ConnectionRow["status"] = "active",
  account = { api_key: "inchk_loja_9876", handle: "loja" },
): ConnectionRow {
  const id = crypto.randomUUID();
  const enc = encryptCredentials(
    account,
    { connectionId: id, storeId, provider: "infinitepay" },
    ENV,
  );
  return {
    id,
    store_id: storeId,
    provider: "infinitepay",
    environment: "production",
    status,
    credentials_ciphertext: enc.ciphertext,
    credentials_iv: enc.iv,
    credentials_tag: enc.tag,
    credentials_key_version: enc.keyVersion,
  };
}

/** Banco de mentira: só o que storeConnections, a migração e getSecret consultam. */
function fakeDb(data: {
  connections?: ConnectionRow[];
  methods?: { store_id: string; method: string; connection_id: string }[];
  secrets?: Record<string, string>;
  onRpc?: (fn: string, args: Record<string, unknown>) => unknown;
}) {
  const connections = data.connections ?? [];
  const methods = data.methods ?? [];
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    let head = false;
    const rows = () => {
      const base: Record<string, unknown>[] =
        table === "store_payment_connections"
          ? connections
          : table === "store_payment_methods"
            ? methods.map((m) => ({
                ...m,
                connection: connections.find((c) => c.id === m.connection_id),
              }))
            : table === "platform_secrets"
              ? Object.entries(data.secrets ?? {}).map(([name, value]) => ({ name, value }))
              : [];
      return base.filter((r) => filters.every(([k, v]) => r[k] === v));
    };
    const q = {
      select: (_cols?: string, opts?: { head?: boolean }) => ((head = !!opts?.head), q),
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) =>
        resolve(head ? { count: rows().length, error: null } : { data: rows(), error: null }),
    };
    return q;
  };
  return {
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => ({
      data: data.onRpc?.(fn, args) ?? null,
      error: null,
    }),
  } as unknown as SupabaseClient;
}

describe("credenciais criptografadas", () => {
  const scope = { connectionId: "c1", storeId: STORE_B, provider: "infinitepay" };
  it("ida e volta com AES-256-GCM e IV diferente a cada vez", () => {
    const a = encryptCredentials({ api_key: "inchk_x" }, scope, ENV);
    const b = encryptCredentials({ api_key: "inchk_x" }, scope, ENV);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toContain("inchk");
    expect(decryptCredentials(a, scope, ENV)).toEqual({ api_key: "inchk_x" });
    expect(last4("inchk_abcd-12x9")).toBe("12x9");
  });
  it("credencial copiada para outra loja não abre", () => {
    const a = encryptCredentials({ api_key: "inchk_x" }, scope, ENV);
    expect(() => decryptCredentials(a, { ...scope, storeId: BEWE_STORE_ID }, ENV)).toThrow();
  });
  it("lê conexão gravada com a chave antiga depois da troca de chave", () => {
    const a = encryptCredentials({ api_key: "inchk_x" }, scope, ENV);
    const rotated = {
      PAYMENT_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
      PAYMENT_CREDENTIALS_KEY_VERSION: "2",
      PAYMENT_CREDENTIALS_KEY_V1: KEY,
    };
    expect(decryptCredentials(a, scope, rotated)).toEqual({ api_key: "inchk_x" });
    expect(encryptCredentials({ a: "b" }, scope, rotated).keyVersion).toBe(2);
  });
  it("sem a chave no servidor, recusa", () => {
    expect(() => encryptCredentials({ a: "b" }, scope, {})).toThrow(/PAYMENT_CREDENTIALS_KEY/);
  });
});

describe("checkout: cada loja recebe na própria conta (fail-closed)", () => {
  it("segunda loja sem conexão NÃO recebe na conta da Bewê", async () => {
    expect(await resolveCheckoutAccount(fakeDb({}), STORE_B, ENV)).toBeNull();
  });
  it("loja com conexão ativa recebe na conta dela", async () => {
    const c = connection(STORE_B);
    const db = fakeDb({
      connections: [c],
      methods: [{ store_id: STORE_B, method: "pix", connection_id: c.id }],
    });
    expect(await resolveCheckoutAccount(db, STORE_B, ENV)).toMatchObject({
      kind: "connection",
      connectionId: c.id,
      account: { apiKey: "inchk_loja_9876", handle: "loja" },
    });
  });
  it("conexão desconectada ou só de outra loja não vende", async () => {
    const off = connection(STORE_B, "disconnected");
    const daBewe = connection(BEWE_STORE_ID);
    const db = fakeDb({
      connections: [off, daBewe],
      methods: [{ store_id: STORE_B, method: "pix", connection_id: off.id }],
    });
    expect(await resolveCheckoutAccount(db, STORE_B, ENV)).toBeNull();
  });
  it("transição: a Bewê usa a configuração antiga só enquanto não tem nenhuma conexão", async () => {
    expect(await resolveCheckoutAccount(fakeDb({}), BEWE_STORE_ID, ENV)).toMatchObject({
      kind: "legacy",
      account: { handle: "bewe" },
    });
    // Depois que existe qualquer conexão (mesmo desconectada), nunca mais.
    const db = fakeDb({ connections: [connection(BEWE_STORE_ID, "disconnected")] });
    expect(await resolveCheckoutAccount(db, BEWE_STORE_ID, ENV)).toBeNull();
  });
});

describe("confirmação: sempre com a conexão gravada no pedido", () => {
  it("pedido antigo da Bewê confirma pela conexão migrada, mesmo sem as variáveis antigas", async () => {
    const migrada = connection(BEWE_STORE_ID, "active", {
      api_key: "inchk_bewe_antiga_1234",
      handle: "bewe",
    });
    const db = fakeDb({ connections: [migrada] });
    const semVariaveis = { PAYMENT_CREDENTIALS_KEY: KEY };
    expect(
      await resolveOrderAccount(
        db,
        {
          id: "o1",
          store_id: BEWE_STORE_ID,
          provider: "infinitepay",
          payment_connection_id: migrada.id,
        },
        semVariaveis,
      ),
    ).toMatchObject({ kind: "connection", connectionId: migrada.id, account: { handle: "bewe" } });
  });
  it("troca ou desconexão não quebram o pedido pendente", async () => {
    const trocada = connection(STORE_B, "replaced");
    const desligada = connection(STORE_B, "disconnected");
    const db = fakeDb({ connections: [trocada, desligada] });
    for (const c of [trocada, desligada])
      expect(
        await resolveOrderAccount(
          db,
          { id: "o", store_id: STORE_B, provider: "infinitepay", payment_connection_id: c.id },
          ENV,
        ),
      ).toMatchObject({ connectionId: c.id });
  });
  it("aviso de uma loja não usa a conta de outra", async () => {
    const daBewe = connection(BEWE_STORE_ID);
    const db = fakeDb({ connections: [daBewe] });
    expect(
      await resolveOrderAccount(
        db,
        { id: "o", store_id: STORE_B, provider: "infinitepay", payment_connection_id: daBewe.id },
        ENV,
      ),
    ).toBeNull();
    // Pedido de outra loja sem conexão: recusado, mesmo com as variáveis antigas no servidor.
    expect(
      await resolveOrderAccount(
        fakeDb({}),
        { id: "o", store_id: STORE_B, provider: "infinitepay", payment_connection_id: null },
        ENV,
      ),
    ).toBeNull();
  });
});

describe("migração da Bewê", () => {
  it("envia só dados criptografados ao banco e não devolve a credencial", async () => {
    let sent: Record<string, unknown> = {};
    const db = fakeDb({
      onRpc: (_fn, args) => {
        sent = args;
        return { outcome: "migrated", connection_id: args["p_id"], orders_linked: 3 };
      },
    });
    const result = await migrateBeweInfinitePay(db, "admin", ENV);
    expect(result).toMatchObject({
      outcome: "migrated",
      ordersLinked: 3,
      accountLabel: "$bewe",
      last4: "1234",
    });
    expect(JSON.stringify(sent)).not.toContain("inchk_bewe_antiga");
    expect(JSON.stringify(result)).not.toContain("inchk_bewe_antiga");
    expect(sent["p_methods"]).toEqual(["pix", "credit_card"]);
    expect(sent["p_store"]).toBe(BEWE_STORE_ID);
  });
  it("sem variáveis antigas: informa se já migrou, sem criar nada", async () => {
    const db = fakeDb({ connections: [connection(BEWE_STORE_ID)] });
    expect(
      await migrateBeweInfinitePay(db, "admin", { PAYMENT_CREDENTIALS_KEY: KEY }),
    ).toMatchObject({
      outcome: "already_exists",
    });
    expect(
      await migrateBeweInfinitePay(fakeDb({}), "admin", { PAYMENT_CREDENTIALS_KEY: KEY }),
    ).toEqual({
      outcome: "no_legacy_config",
    });
  });
});

describe("cobrança da Central continua na conta da Shopconect", () => {
  it("lê só platform_secrets e ignora PAGARME_SECRET_KEY do servidor", async () => {
    const before = process.env["PAGARME_SECRET_KEY"];
    process.env["PAGARME_SECRET_KEY"] = "sk_da_loja_bewe";
    try {
      const comChave = fakeDb({ secrets: { pagarme_secret_key: "sk_shopconect" } });
      expect(await getSecret(comChave, "pagarme_secret_key")).toBe("sk_shopconect");
      expect(await getSecret(fakeDb({}), "pagarme_secret_key")).toBeNull();
    } finally {
      if (before === undefined) delete process.env["PAGARME_SECRET_KEY"];
      else process.env["PAGARME_SECRET_KEY"] = before;
    }
  });
});
