import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { InfinitePayConnect } from "@/components/portal/InfinitePayConnect";
import { PagarmeConnect, StoneWebhookSteps } from "@/components/portal/PagarmeConnect";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/shop/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Connection = {
  id: string;
  provider: "infinitepay" | "mercadopago" | "pagarme";
  environment: "test" | "production";
  status: "active" | "replaced" | "disconnected";
  source: "manual" | "oauth" | "legacy_env";
  account_label: string | null;
  secret_last4: string | null;
  created_at: string;
  status_changed_at: string | null;
};
type PaymentStatus = {
  canSell: boolean;
  legacyTransition: boolean;
  webhookUrls?: Record<string, string>;
  connections: Connection[];
  methods: { method: "pix" | "credit_card" | "boleto"; connection_id: string }[];
};

const PROVIDER = {
  infinitepay: "InfinitePay",
  mercadopago: "Mercado Pago",
  pagarme: "Stone / Pagar.me",
};
const METHOD = { pix: "Pix", credit_card: "Cartão de crédito", boleto: "Boleto" };
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

async function api(init?: RequestInit) {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo no painel.");
  const response = await fetch("/api/admin/payment-settings", {
    ...init,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error || "Não foi possível consultar os pagamentos.");
  return body;
}

/** Meios de pagamento da loja: as vendas caem na conta do próprio lojista. */
export function AdminPaymentSettings() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["admin", "payment-settings"],
    retry: false,
    staleTime: 0,
    queryFn: async () => (await api()) as unknown as PaymentStatus,
  });
  const disconnect = useMutation({
    mutationFn: (connectionId: string) =>
      api({ method: "POST", body: JSON.stringify({ action: "disconnect", connectionId }) }),
    onSuccess: async () => {
      toast.success("Conexão desligada. A loja não aceita novas vendas por ela.");
      await qc.invalidateQueries({ queryKey: ["admin", "payment-settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const data = status.data;
  const active = data?.connections.filter((c) => c.status === "active") ?? [];
  const history = data?.connections.filter((c) => c.status !== "active") ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <CreditCard className="size-6" />
          </span>
          <div>
            <h2 className="text-2xl font-bold">Meios de pagamento</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              As vendas da sua loja caem direto na <strong>sua conta</strong> do meio de pagamento
              conectado. A Shopconect não recebe nem repassa esse dinheiro.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => void status.refetch()}
          disabled={status.isFetching}
        >
          <RefreshCw className="mr-2 size-4" /> Atualizar
        </Button>
      </section>

      {status.isPending ? (
        <LoadingState />
      ) : status.isError ? (
        <ErrorState message={status.error.message} onRetry={() => void status.refetch()} />
      ) : (
        <>
          <div
            role="status"
            className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${
              data!.canSell
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {data!.canSell ? (
              <CheckCircle2 className="size-5 shrink-0" />
            ) : (
              <AlertTriangle className="size-5 shrink-0" />
            )}
            <p>
              {data!.legacyTransition
                ? "Sua loja está vendendo pela configuração antiga da InfinitePay. Ela será passada para a conexão da sua loja, sem interromper as vendas."
                : data!.canSell
                  ? "Sua loja está pronta para receber pagamentos."
                  : "Sua loja ainda não aceita pagamentos online. Conecte um meio de pagamento para liberar o checkout."}
            </p>
          </div>

          <section className="rounded-2xl border bg-card shadow-sm">
            <header className="border-b p-5">
              <h3 className="font-semibold">Conexões ativas</h3>
            </header>
            {active.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Nenhuma conexão ativa.</p>
            ) : (
              <ul className="divide-y">
                {active.map((c) => {
                  const methods = data!.methods.filter((m) => m.connection_id === c.id);
                  return (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-4 p-5"
                    >
                      <div>
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {PROVIDER[c.provider]}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                              c.environment === "production"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {c.environment === "production" ? "Produção" : "Teste"}
                          </span>
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {[c.account_label, c.secret_last4 ? `chave …${c.secret_last4}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                          {" · conectada em "}
                          {date(c.created_at)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Atende:{" "}
                          {methods.length
                            ? methods.map((m) => METHOD[m.method]).join(", ")
                            : "nenhuma forma de pagamento"}
                        </p>
                        {c.provider === "pagarme" && c.environment === "test" && (
                          <p className="mt-1 text-xs text-amber-700">
                            Chave de teste: a loja não vende com ela.
                          </p>
                        )}
                        {data!.webhookUrls?.[c.id] && (
                          <div className="mt-3 max-w-xl">
                            <StoneWebhookSteps url={data!.webhookUrls[c.id]!} />
                          </div>
                        )}
                      </div>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="outline" size="sm" disabled={disconnect.isPending}>
                            {disconnect.isPending && disconnect.variables === c.id ? (
                              <Loader2 className="mr-2 size-4 animate-spin" />
                            ) : (
                              <Unplug className="mr-2 size-4" />
                            )}
                            Desconectar
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Desconectar {PROVIDER[c.provider]}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              A loja para de aceitar novas vendas por esta conta na hora. Pedidos já
                              feitos continuam sendo confirmados normalmente.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-white hover:bg-destructive/90"
                              onClick={() => disconnect.mutate(c.id)}
                            >
                              Desconectar
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            {(["infinitepay", "mercadopago", "pagarme"] as const).map((p) => (
              <div key={p} className="rounded-2xl border bg-card p-5 shadow-sm">
                <h3 className="font-semibold">{PROVIDER[p]}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {p === "infinitepay"
                    ? "Pix e cartão. Conecte só com a sua InfiniteTag, sem chave."
                    : p === "mercadopago"
                      ? "Conecte com um clique, entrando na sua conta."
                      : "Pix, cartão e boleto. Cole a chave secreta da sua conta; validamos na hora."}
                </p>
                {p === "infinitepay" ? (
                  <InfinitePayConnect
                    send={(body) => api({ method: "POST", body: JSON.stringify(body) })}
                    onDone={() =>
                      void qc.invalidateQueries({ queryKey: ["admin", "payment-settings"] })
                    }
                    replacing={active.some((c) => c.provider === "infinitepay")}
                  />
                ) : p === "pagarme" ? (
                  <PagarmeConnect
                    send={(body) => api({ method: "POST", body: JSON.stringify(body) })}
                    onDone={() =>
                      void qc.invalidateQueries({ queryKey: ["admin", "payment-settings"] })
                    }
                    replacing={active.some((c) => c.provider === "pagarme")}
                  />
                ) : (
                  <Button className="mt-4 w-full" variant="outline" disabled>
                    <PlugZap className="mr-2 size-4" /> Em breve
                  </Button>
                )}
              </div>
            ))}
          </section>

          {history.length > 0 && (
            <section className="rounded-2xl border bg-card p-5 text-sm shadow-sm">
              <h3 className="font-semibold">Conexões anteriores</h3>
              <ul className="mt-3 space-y-1 text-muted-foreground">
                {history.map((c) => (
                  <li key={c.id}>
                    {PROVIDER[c.provider]} · {c.secret_last4 ? `…${c.secret_last4} · ` : ""}
                    {c.status === "replaced" ? "substituída" : "desconectada"}
                    {c.status_changed_at ? ` em ${date(c.status_changed_at)}` : ""}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <section className="flex items-start gap-3 rounded-xl border bg-card p-5">
        <ShieldCheck className="size-5 shrink-0 text-primary" />
        <p className="text-sm leading-6 text-muted-foreground">
          As chaves ficam guardadas criptografadas e nunca aparecem de novo nesta tela; mostramos só
          o final. Só quem administra a loja pode conectar ou desconectar, e tudo fica registrado.
        </p>
      </section>
    </div>
  );
}
