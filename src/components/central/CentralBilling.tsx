import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingFetch } from "@/lib/billingApi";
import { brl, PLANS_KEY } from "@/lib/plans";

type BillingState = {
  configured: boolean;
  testMode: boolean;
  keyEnding: string | null;
  webhookUrl: string | null;
  plans: { id: string; name: string; price: number; active: boolean; published: boolean }[];
};

const KEY = ["central", "billing"] as const;
const EVENTS = [
  "order.paid",
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.paid",
  "charge.payment_failed",
];

/** Recebimentos da Shopconect: assinaturas dos lojistas e taxa de implantação, pela Stone. */
export function CentralBilling() {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: KEY,
    queryFn: () => billingFetch<BillingState>("/api/central/cobranca"),
    retry: false,
  });
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState(false);
  const action = useMutation({
    mutationFn: (body: object) => billingFetch<BillingState>("/api/central/cobranca", body),
    onSuccess: async (data, body) => {
      qc.setQueryData(KEY, data);
      await qc.invalidateQueries({ queryKey: PLANS_KEY });
      const done = (body as { action: string }).action;
      toast.success(
        done === "save-key"
          ? "Chave da Stone salva e testada."
          : done === "remove-key"
            ? "Chave removida. A cobrança foi desligada."
            : "Planos publicados na Stone.",
      );
      setKey("");
      setEditing(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const s = state.data;

  const save = (event: FormEvent) => {
    event.preventDefault();
    action.mutate({ action: "save-key", key });
  };
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Copiado.");
  };
  const pending = s?.plans.filter((p) => p.active && !p.published) ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card shadow-sm">
        <div className="border-b px-5 py-4">
          <h2 className="text-base font-bold">Formas de recebimento</h2>
          <p className="text-sm text-muted-foreground">
            Como a Shopconect recebe dos lojistas: assinatura dos planos e taxa de implantação.
          </p>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
          <article className="flex flex-col rounded-xl border bg-card">
            <div className="grid h-24 place-items-center rounded-t-xl border-b bg-[#00a868]/[0.06]">
              <span className="text-3xl font-black tracking-tight text-[#00a868]">stone</span>
            </div>
            <div className="flex flex-1 flex-col p-4">
              <p className="font-semibold">Stone (Pagar.me)</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Cartão de crédito com cobrança automática todo mês. A mesma conta do Tendidesk.
              </p>
              <div className="mt-auto flex items-center justify-between border-t pt-3 text-sm">
                <button
                  onClick={() => setEditing((v) => !v)}
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-slate-950"
                >
                  <KeyRound className="size-4" /> Configurar
                </button>
                {state.isLoading ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <span
                      className={`size-2 rounded-full ${s?.configured ? "bg-emerald-500" : "bg-slate-300"}`}
                    />
                    {s?.configured
                      ? s.testMode
                        ? "Ativo · teste"
                        : "Ativo · produção"
                      : "Inativo"}
                  </span>
                )}
              </div>
            </div>
          </article>
          {["Mercado Pago", "PagBank"].map((name) => (
            <article
              key={name}
              className="flex flex-col rounded-xl border border-dashed bg-secondary/40 p-4 text-muted-foreground"
            >
              <p className="font-semibold text-slate-600">{name}</p>
              <p className="mt-1 text-sm">Em breve.</p>
            </article>
          ))}
        </div>
        {state.error && (
          <p className="px-5 pb-5 text-sm text-destructive">{(state.error as Error).message}</p>
        )}
      </section>

      {s && (editing || !s.configured) && (
        <section className="rounded-xl border bg-card shadow-sm">
          <div className="border-b px-5 py-4">
            <h3 className="font-bold">Chave secreta da Stone</h3>
            <p className="text-sm text-muted-foreground">
              No painel da Pagar.me: <strong>Configurações → Chaves</strong>. Copie a{" "}
              <strong>chave secreta</strong> (começa com <code>sk_</code>). Ela fica guardada só no
              servidor e não aparece de novo aqui.
            </p>
          </div>
          <form onSubmit={save} className="flex flex-wrap items-end gap-3 px-5 py-5">
            <div className="min-w-64 flex-1 space-y-1.5">
              <Label htmlFor="stone-key">Chave secreta</Label>
              <Input
                id="stone-key"
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={s.keyEnding ? `salva, termina em …${s.keyEnding}` : "sk_..."}
              />
            </div>
            <Button type="submit" disabled={action.isPending || !key.trim()}>
              {action.isPending ? "Testando…" : "Testar e salvar"}
            </Button>
            {s.configured && (
              <Button
                type="button"
                variant="outline"
                disabled={action.isPending}
                onClick={() => {
                  if (
                    confirm("Remover a chave? Os lojistas não conseguirão pagar até salvar outra.")
                  )
                    action.mutate({ action: "remove-key" });
                }}
              >
                Remover chave
              </Button>
            )}
          </form>
        </section>
      )}

      {s?.configured && (
        <>
          {s.testMode && (
            <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <AlertTriangle className="size-4 shrink-0" />
              Chave de <strong>teste</strong>: nenhum cartão é cobrado de verdade. Troque pela chave
              de produção quando for vender.
            </p>
          )}

          <section className="rounded-xl border bg-card shadow-sm">
            <div className="border-b px-5 py-4">
              <h3 className="font-bold">1. Aviso de pagamento (webhook)</h3>
              <p className="text-sm text-muted-foreground">
                Faz a Shopconect saber na hora quando um lojista paga, atrasa ou cancela. Na
                Pagar.me: <strong>Configurações → Webhooks → Criar webhook</strong>. Cole o endereço
                abaixo e marque os eventos listados. O webhook do Tendidesk continua lá, não mexa
                nele.
              </p>
            </div>
            <div className="space-y-4 px-5 py-5">
              {s.webhookUrl && (
                <div className="flex items-center gap-2 rounded-lg border bg-secondary/50 p-2 pl-3">
                  <code className="min-w-0 flex-1 truncate text-xs">{s.webhookUrl}</code>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => void copy(s.webhookUrl!)}
                  >
                    <Copy className="size-3.5" /> Copiar
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {EVENTS.map((e) => (
                  <code key={e} className="rounded bg-secondary px-2 py-0.5 text-xs">
                    {e}
                  </code>
                ))}
              </div>
              <a
                href="https://dash.pagar.me"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:underline"
              >
                Abrir o painel da Pagar.me <ExternalLink className="size-3.5" />
              </a>
            </div>
          </section>

          <section className="rounded-xl border bg-card shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
              <div>
                <h3 className="font-bold">2. Planos na Stone</h3>
                <p className="text-sm text-muted-foreground">
                  Cada plano ativo precisa existir na Stone para o lojista assinar. Mudou o preço?
                  Publique de novo: quem já assinou continua no valor antigo.
                </p>
              </div>
              <Button
                className="gap-2"
                disabled={action.isPending || pending.length === 0}
                onClick={() => action.mutate({ action: "publish-plans" })}
              >
                <Upload className="size-4" />
                {pending.length ? `Publicar ${pending.length} plano(s)` : "Tudo publicado"}
              </Button>
            </div>
            <ul className="divide-y">
              {s.plans.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <span>
                    <strong>{p.name}</strong> · {brl(p.price)}/mês
                    {!p.active && <span className="text-muted-foreground"> · inativo</span>}
                  </span>
                  {p.published ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="size-3.5" /> Na Stone
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-amber-700">Falta publicar</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
