import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptCredentials, last4 } from "./credentials";
import { legacyInfinitePayAccount } from "./infinitepay-config";
import { BEWE_STORE_ID } from "./storeConnections";

type Env = Record<string, string | undefined>;

export type MigrationResult =
  | {
      outcome: "migrated";
      connectionId: string;
      ordersLinked: number;
      accountLabel: string;
      last4: string;
    }
  | { outcome: "already_exists"; connectionId: string }
  | { outcome: "no_legacy_config" };

/**
 * Passo único da transição: copia a conta InfinitePay antiga da Bewê (variáveis do servidor)
 * para uma conexão da loja Bewê, criptografada. Idempotente: se a Bewê já tem qualquer conexão
 * InfinitePay (migrada, trocada ou desconectada), não faz nada. Liga Pix e cartão a ela e grava
 * a conexão nos pedidos antigos da Bewê pela InfinitePay, para eles confirmarem sem as variáveis.
 *
 * Só a InfinitePay migra. A chave Pagar.me de teste da loja NÃO vira conexão (fica desligada
 * até o PR do Pagar.me). Nada aqui escreve credencial em log ou na resposta.
 */
export async function migrateBeweInfinitePay(
  db: SupabaseClient,
  actorId: string,
  env: Env = process.env,
): Promise<MigrationResult> {
  const account = legacyInfinitePayAccount(env);
  if (!account) {
    // Sem as variáveis: se já migrou antes, responde isso; senão, não há o que migrar.
    const { data } = await db
      .from("store_payment_connections")
      .select("id")
      .eq("store_id", BEWE_STORE_ID)
      .eq("provider", "infinitepay")
      .order("created_at")
      .limit(1)
      .maybeSingle();
    const id = (data as { id?: string } | null)?.id;
    return id ? { outcome: "already_exists", connectionId: id } : { outcome: "no_legacy_config" };
  }
  const connectionId = crypto.randomUUID();
  const encrypted = encryptCredentials(
    { api_key: account.apiKey ?? "", handle: account.handle },
    { connectionId, storeId: BEWE_STORE_ID, provider: "infinitepay" },
    env,
  );
  const accountLabel = `$${account.handle}`;
  const { data, error } = await db.rpc("store_payment_migrate_legacy", {
    p_store: BEWE_STORE_ID,
    p_provider: "infinitepay",
    p_environment: "production",
    p_id: connectionId,
    p_account_label: accountLabel,
    p_secret_last4: last4(account.apiKey ?? ""),
    p_ciphertext: encrypted.ciphertext,
    p_iv: encrypted.iv,
    p_tag: encrypted.tag,
    p_key_version: encrypted.keyVersion,
    p_methods: ["pix", "credit_card"],
    p_actor: actorId,
  });
  if (error) throw new Error("migration_failed");
  const result = data as { outcome: string; connection_id: string; orders_linked?: number };
  if (result.outcome === "already_exists")
    return { outcome: "already_exists", connectionId: result.connection_id };
  return {
    outcome: "migrated",
    connectionId: result.connection_id,
    ordersLinked: Number(result.orders_linked ?? 0),
    accountLabel,
    last4: last4(account.apiKey ?? ""),
  };
}
