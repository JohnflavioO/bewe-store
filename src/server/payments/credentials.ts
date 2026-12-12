import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Criptografia das credenciais de pagamento das lojas (só no servidor).
 *
 * AES-256-GCM com IV aleatório de 12 bytes. A versão da chave vai gravada junto, para trocar a
 * chave no futuro sem perder as conexões antigas. Os dados adicionais (AAD) amarram o texto
 * cifrado à conexão, à loja e ao provedor: copiar a credencial de uma loja para outra no banco
 * faz a decriptação falhar.
 *
 * Chaves (variáveis do servidor, nunca no navegador nem no Git):
 * - PAYMENT_CREDENTIALS_KEY: chave atual, 32 bytes em base64.
 * - PAYMENT_CREDENTIALS_KEY_VERSION: número da chave atual (padrão 1).
 * - PAYMENT_CREDENTIALS_KEY_V<n>: chaves antigas, só para ler conexões gravadas com elas.
 */
export type EncryptedCredentials = {
  ciphertext: string;
  iv: string;
  tag: string;
  keyVersion: number;
};

export type CredentialScope = { connectionId: string; storeId: string; provider: string };

export class CredentialsKeyMissingError extends Error {
  constructor() {
    super("PAYMENT_CREDENTIALS_KEY ausente ou inválida no servidor.");
  }
}

type Env = Record<string, string | undefined>;

function parseKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const key = Buffer.from(raw.trim(), "base64");
  return key.length === 32 ? key : null;
}

export function currentKey(env: Env = process.env): { key: Buffer; version: number } {
  const key = parseKey(env["PAYMENT_CREDENTIALS_KEY"]);
  const version = Number(env["PAYMENT_CREDENTIALS_KEY_VERSION"] ?? "1");
  if (!key || !Number.isInteger(version) || version < 1) throw new CredentialsKeyMissingError();
  return { key, version };
}

function keyFor(version: number, env: Env): Buffer {
  const current = currentKey(env);
  if (current.version === version) return current.key;
  const old = parseKey(env[`PAYMENT_CREDENTIALS_KEY_V${version}`]);
  if (!old) throw new CredentialsKeyMissingError();
  return old;
}

const aad = (s: CredentialScope) => Buffer.from(`${s.connectionId}|${s.storeId}|${s.provider}`);

export function encryptCredentials(
  value: Record<string, string>,
  scope: CredentialScope,
  env: Env = process.env,
): EncryptedCredentials {
  const { key, version } = currentKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(scope));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    keyVersion: version,
  };
}

export function decryptCredentials(
  enc: EncryptedCredentials,
  scope: CredentialScope,
  env: Env = process.env,
): Record<string, string> {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(enc.keyVersion, env),
    Buffer.from(enc.iv, "base64"),
  );
  decipher.setAAD(aad(scope));
  decipher.setAuthTag(Buffer.from(enc.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(enc.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const parsed = JSON.parse(plain) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("credenciais inválidas");
  return parsed as Record<string, string>;
}

/** Final da credencial para mostrar na tela (ex.: "a3f9"). Só letras e números. */
export function last4(secret: string): string {
  return secret.replace(/[^A-Za-z0-9]/g, "").slice(-4);
}
