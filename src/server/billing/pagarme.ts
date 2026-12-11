/**
 * Cliente mínimo da API v5 da Pagar.me (Stone), só no servidor.
 * Autenticação: HTTP Basic com a chave secreta como usuário e senha vazia.
 * A chave escolhe o ambiente: sk_test_ (testes) ou sk_ (produção), no mesmo endereço.
 */

export type PagarmeRequest = <T = unknown>(
  path: string,
  init?: { method?: string; body?: unknown; timeoutMs?: number },
) => Promise<T>;

export class PagarmeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PagarmeError";
  }
}

const BASE = "https://api.pagar.me/core/v5";

export const isTestKey = (key: string) => key.startsWith("sk_test_");

/** Confere o formato da chave secreta (pega colagem da chave pública ou incompleta). */
export function validateSecretKey(key: string): string | null {
  const value = key.trim();
  if (!value) return "Cole a chave secreta.";
  if (value.startsWith("pk_"))
    return 'Esta é a chave pública. Use a chave secreta, que começa com "sk_".';
  if (!value.startsWith("sk_")) return 'A chave secreta da Stone (Pagar.me) começa com "sk_".';
  if (/\s/.test(value) || value.length < 16 || value.length > 200)
    return "A chave parece incompleta. Copie de novo no painel da Pagar.me.";
  return null;
}

function describeError(payload: unknown, status: number): string {
  if (status === 401) return "A Stone recusou a chave secreta (inválida ou de outro ambiente).";
  const p = (payload ?? {}) as { message?: unknown; errors?: unknown };
  const message = typeof p.message === "string" ? p.message : "";
  const errors =
    p.errors && typeof p.errors === "object"
      ? Object.entries(p.errors as Record<string, unknown>)
          .map(([f, v]) => `${f}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
          .join("; ")
      : "";
  return [message, errors].filter(Boolean).join(" · ") || `Erro ${status} da Stone.`;
}

/** Ambiente de testes da Stone: com chave sk_test_, os links de pagamento ficam aqui. */
const SANDBOX = "https://sdx-api.pagar.me/core/v5";

export function createPagarmeClient(
  secretKey: string,
  fetchImpl: typeof fetch = fetch,
  /** Endereço fixo (sem tentar o ambiente de testes). */
  only?: "sandbox",
): PagarmeRequest {
  const authorization = `Basic ${btoa(`${secretKey}:`)}`;
  const call = async (
    base: string,
    path: string,
    init: { method?: string; body?: unknown; timeoutMs?: number },
  ) => {
    const response = await fetchImpl(`${base}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization,
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : null,
      signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
    });
    const payload: unknown = await response.json().catch(() => null);
    return { response, payload };
  };
  return async <T>(
    path: string,
    init: { method?: string; body?: unknown; timeoutMs?: number } = {},
  ) => {
    let { response, payload } = await call(only === "sandbox" ? SANDBOX : BASE, path, init);
    // Chave de teste recusada no endereço principal (ex.: links de pagamento): tenta o de testes.
    if (!only && isTestKey(secretKey) && (response.status === 401 || response.status === 404))
      ({ response, payload } = await call(SANDBOX, path, init));
    if (!response.ok)
      throw new PagarmeError(describeError(payload, response.status), response.status);
    return payload as T;
  };
}

export const toCents = (reais: number) => Math.round(reais * 100);

/** Clientes para consultas: o principal e, com chave de teste, o ambiente de testes também. */
export function pagarmeClients(secretKey: string): PagarmeRequest[] {
  const main = createPagarmeClient(secretKey);
  return isTestKey(secretKey) ? [main, createPagarmeClient(secretKey, fetch, "sandbox")] : [main];
}
