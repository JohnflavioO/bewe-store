import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase } from "@/lib/supabase";
import { billingFetch } from "@/lib/billingApi";
import {
  brl,
  SETUP_FEE,
  SUBSCRIPTION,
  usePlans,
  type SetupFeeStatus,
  type SubscriptionStatus,
} from "@/lib/plans";

/** Data do banco (ISO) -> valor do campo de data (AAAA-MM-DD), no fuso do navegador. */
const toDateInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Campo de data -> fim do dia no fuso do navegador. */
const fromDateInput = (value: string) =>
  value ? new Date(`${value}T23:59:59`).toISOString() : null;

export function StoreSubscription({
  storeId,
  planId,
  status,
  trialEndsAt,
  periodEnd,
  setupFee,
  onSaved,
}: {
  storeId: string;
  planId: string | null;
  status: SubscriptionStatus | null;
  trialEndsAt: string | null;
  periodEnd: string | null;
  setupFee: SetupFeeStatus;
  /** Chamado depois de salvar, com um resumo do que ficou. */
  onSaved?: (detail: string) => unknown;
}) {
  const plans = usePlans();
  const qc = useQueryClient();
  const [plan, setPlan] = useState(planId ?? "");
  const [state, setState] = useState<SubscriptionStatus>(status ?? "trialing");
  const [trial, setTrial] = useState(toDateInput(trialEndsAt));
  const [period, setPeriod] = useState(toDateInput(periodEnd));
  const [setup, setSetup] = useState<SetupFeeStatus>(setupFee);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);

  /** Pergunta à Stone se a implantação ou a assinatura desta loja já foram pagas. */
  const checkStone = async () => {
    setChecking(true);
    try {
      const r = await billingFetch<{
        setup: string | null;
        subscription: string | null;
        notes: string[];
      }>("/api/central/cobranca", { action: "sync-store", storeId });
      setNotes(r.notes);
      if (r.setup || r.subscription) {
        toast.success("Pagamento encontrado na Stone e atualizado.");
        await qc.invalidateQueries({ queryKey: ["central"] });
      } else toast.message("Nenhum pagamento novo encontrado na Stone.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível conferir na Stone.");
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    setSaving(true);
    const { error } = await getSupabase()
      .from("store_subscriptions")
      .upsert(
        {
          store_id: storeId,
          plan_id: plan || null,
          status: state,
          trial_ends_at: fromDateInput(trial),
          current_period_end: fromDateInput(period),
          ...(setup !== setupFee
            ? {
                setup_fee_status: setup,
                ...(setup === "paid" ? { setup_paid_at: new Date().toISOString() } : {}),
              }
            : {}),
        },
        { onConflict: "store_id" },
      );
    setSaving(false);
    if (error) return void toast.error(error.message);
    const planName = plans.data?.find((p) => p.id === plan)?.name ?? "sem plano";
    await onSaved?.(`${planName} · ${SUBSCRIPTION[state].label}`);
    toast.success("Assinatura atualizada.");
    await qc.invalidateQueries({ queryKey: ["central"] });
  };

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">Plano e assinatura</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`plan-${storeId}`}>Plano</Label>
          <select
            id={`plan-${storeId}`}
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-card px-2 text-sm"
          >
            <option value="">Sem plano</option>
            {plans.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {brl(p.price_monthly)}/mês{p.is_active ? "" : " (inativo)"}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`sub-${storeId}`}>Situação</Label>
          <select
            id={`sub-${storeId}`}
            value={state}
            onChange={(e) => setState(e.target.value as SubscriptionStatus)}
            className="h-9 w-full rounded-lg border border-border bg-card px-2 text-sm"
          >
            {(Object.keys(SUBSCRIPTION) as SubscriptionStatus[]).map((s) => (
              <option key={s} value={s}>
                {SUBSCRIPTION[s].label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`trial-${storeId}`}>Teste grátis até</Label>
          <Input
            id={`trial-${storeId}`}
            type="date"
            value={trial}
            onChange={(e) => setTrial(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`period-${storeId}`}>Pago até</Label>
          <Input
            id={`period-${storeId}`}
            type="date"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
        </div>
        {setupFee !== "none" && (
          <div className="space-y-1.5">
            <Label htmlFor={`setup-${storeId}`}>Implantação</Label>
            <select
              id={`setup-${storeId}`}
              value={setup}
              onChange={(e) => setSetup(e.target.value as SetupFeeStatus)}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-sm"
            >
              {(Object.keys(SETUP_FEE) as Exclude<SetupFeeStatus, "none">[]).map((k) => (
                <option key={k} value={k}>
                  {SETUP_FEE[k].label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={() => void save()} disabled={saving}>
          {saving ? "Salvando…" : "Salvar assinatura"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => void checkStone()} disabled={checking}>
          {checking ? "Conferindo…" : "Conferir na Stone"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Pagamentos pela Stone atualizam sozinhos. Use aqui para pagamentos por fora.
        </p>
      </div>
      {notes.length > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
