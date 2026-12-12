// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { connectInfinitePay } from "./connectInfinitePay";
import { infinitePayAccountFrom } from "./infinitepay-config";

const ENV = { PAYMENT_CREDENTIALS_KEY: randomBytes(32).toString("base64") };
const PLATFORM = { appBaseUrl: "https://loja.test", supabaseUrl: "x", serviceRoleKey: "x" };

function db() {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: fn === "store_payment_connect" ? args["p_id"] : null, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const okFetch = () =>
  vi.fn(async () => Response.json({ url: "https://checkout.infinitepay.com.br/abc" }));

describe("conectar InfinitePay só com a InfiniteTag", () => {
  it("cria o link de teste de R$ 1,00 sem chave, grava criptografado e liga Pix e cartão", async () => {
    const fetchImpl = okFetch();
    const { client, calls } = db();
    const result = await connectInfinitePay(
      client,
      { storeId: "s1", actorId: "u1", tag: " $MinhaLoja " },
      PLATFORM,
      ENV,
      fetchImpl as unknown as typeof fetch,
    );
    expect(result).toMatchObject({ ok: true, accountLabel: "$minhaloja" });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["X-Api-Key"]).toBeUndefined();
    const body = JSON.parse(String(init.body));
    expect(body.handle).toBe("minhaloja");
    expect(body.items).toEqual([
      { quantity: 1, price: 100, description: "Teste de conexão Shopconect" },
    ]);
    expect(body.options).toBeUndefined();
    expect(calls.map((c) => c.fn)).toEqual([
      "store_payment_connect",
      "store_payment_set_method",
      "store_payment_set_method",
    ]);
    expect(JSON.stringify(calls[0]!.args)).not.toContain('minhaloja"}');
    expect(calls[0]!.args["p_environment"]).toBe("production");
  });

  it("InfinitePay recusa a tag: não grava nada", async () => {
    const { client, calls } = db();
    const result = await connectInfinitePay(
      client,
      { storeId: "s1", actorId: "u1", tag: "naoexiste" },
      PLATFORM,
      ENV,
      vi.fn(async () => new Response("{}", { status: 400 })) as unknown as typeof fetch,
    );
    expect(result).toEqual({ ok: false, reason: "checkout_not_enabled" });
    expect(calls).toEqual([]);
  });

  it("tag inválida nem chega na InfinitePay", async () => {
    const fetchImpl = okFetch();
    const { client } = db();
    expect(
      await connectInfinitePay(
        client,
        { storeId: "s", actorId: "u", tag: "a b/c" },
        PLATFORM,
        ENV,
        fetchImpl as unknown as typeof fetch,
      ),
    ).toEqual({ ok: false, reason: "invalid_tag" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("a chave inchk_ é opcional", () => {
    expect(infinitePayAccountFrom({ handle: "loja" })).toEqual({ handle: "loja" });
    expect(infinitePayAccountFrom({ handle: "loja", api_key: "inchk_x" })).toEqual({
      handle: "loja",
      apiKey: "inchk_x",
    });
    expect(infinitePayAccountFrom({ handle: "loja", api_key: "outra" })).toBeNull();
  });
});
