import { useMutation } from "@tanstack/react-query";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";

type Result =
  | { outcome: "migrated"; ordersLinked: number; accountLabel: string; last4: string }
  | { outcome: "already_exists" }
  | { outcome: "no_legacy_config" };

/**
 * Transição do pagamento por loja (PR 1). NÃO é a cobrança da Central: passa a conta
 * InfinitePay antiga da Bewê (variáveis do servidor) para a conexão da LOJA Bewê.
 * Pode ser clicado de novo sem efeito: a migração é idempotente.
 */
export function BewePaymentMigration() {
  const migrate = useMutation({
    mutationFn: async (): Promise<Result> => {
      const { data } = await getSupabase().auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada.");
      const response = await fetch("/api/central/pagamento-bewe", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      const body = (await response.json().catch(() => ({}))) as Result & { error?: string };
      if (!response.ok) throw new Error(body.error || "Não foi possível migrar.");
      return body;
    },
  });
  const r = migrate.data;
  return (
    <section className="mt-6 rounded-xl border border-dashed bg-white p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
        Transição · pagamento das lojas
      </p>
      <h3 className="mt-1 font-semibold">Passar a InfinitePay da Bewê para a conexão da loja</h3>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
        Não mexe na cobrança da Shopconect acima. Copia a conta InfinitePay que hoje está nas
        variáveis do servidor para a conexão da loja Bewê, criptografada, e liga os pedidos
        pendentes dela a essa conexão. Pode clicar de novo: não duplica nem troca nada.
      </p>
      <Button
        className="mt-4"
        variant="outline"
        onClick={() => migrate.mutate()}
        disabled={migrate.isPending}
      >
        {migrate.isPending ? (
          <Loader2 className="mr-2 size-4 animate-spin" />
        ) : (
          <ArrowRightLeft className="mr-2 size-4" />
        )}
        Migrar pagamento da Bewê
      </Button>
      {migrate.isError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {migrate.error.message}
        </p>
      )}
      {r && (
        <p role="status" className="mt-3 text-sm text-slate-700">
          {r.outcome === "migrated"
            ? `Migrado: ${r.accountLabel}, chave …${r.last4}. ${r.ordersLinked} pedido(s) ligados à conexão.`
            : r.outcome === "already_exists"
              ? "A Bewê já tem a conexão dela. Nada foi alterado."
              : "Não há configuração antiga da InfinitePay no servidor. Nada foi alterado."}
        </p>
      )}
    </section>
  );
}
