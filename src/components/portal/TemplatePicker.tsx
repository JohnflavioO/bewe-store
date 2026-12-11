import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LayoutTemplate, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { MY_FEATURES_KEY, useMyStoreFeatures, type Template } from "@/lib/myStorePlan";
import { STORE_IDENTITY_KEY } from "@/services/storeIdentity";

const OPTIONS: { id: Template; name: string; text: string }[] = [
  { id: "classico", name: "Clássico", text: "Faixas coloridas, cantos suaves e a fonte da loja." },
  { id: "moderno", name: "Moderno", text: "Topo limpo, cartões arredondados e botões em pílula." },
  { id: "minimalista", name: "Minimalista", text: "Muito branco, sem bordas e foco nas fotos." },
];

/** Miniatura do template (desenho simples, nas cores neutras do painel). */
function Thumb({ id }: { id: Template }) {
  const modern = id === "moderno";
  const minimal = id === "minimalista";
  const card = minimal
    ? "rounded-none bg-slate-100"
    : modern
      ? "rounded-lg bg-white shadow"
      : "rounded border bg-white";
  return (
    <div className="overflow-hidden rounded-md border bg-white">
      <div
        className={`h-2 ${minimal ? "border-b bg-white" : modern ? "bg-emerald-500" : "bg-slate-800"}`}
      />
      <div
        className={`flex h-5 items-center gap-1 px-2 ${minimal || modern ? "border-b bg-white" : "bg-amber-100"}`}
      >
        <span className="h-1.5 w-6 rounded bg-slate-700" />
        <span
          className={`ml-auto h-2 w-10 ${modern ? "rounded-full" : minimal ? "" : "rounded"} bg-slate-200`}
        />
      </div>
      <div
        className={`grid grid-cols-3 gap-1.5 p-2 ${minimal ? "" : modern ? "bg-slate-50" : "bg-amber-50/60"}`}
      >
        {[0, 1, 2].map((i) => (
          <div key={i} className={`p-1 ${card}`}>
            <div className={`aspect-square ${minimal ? "" : "rounded-sm"} bg-slate-200`} />
            <div className="mt-1 h-1 w-3/4 rounded bg-slate-300" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Escolha do template da vitrine: livre no plano Venda+; nos outros planos, o Clássico. */
export function TemplatePicker() {
  const qc = useQueryClient();
  const features = useMyStoreFeatures();
  const [saving, setSaving] = useState<Template | null>(null);
  const f = features.data;
  const allowed = f?.templates === true;
  const active = allowed ? (f?.chosen ?? "classico") : "classico";

  const choose = async (id: Template) => {
    setSaving(id);
    const { error } = await getSupabase().rpc("set_my_store_template", { p_template: id });
    setSaving(null);
    if (error) return void toast.error(error.message);
    toast.success("Template aplicado na loja.");
    await Promise.all([
      qc.invalidateQueries({ queryKey: MY_FEATURES_KEY }),
      qc.invalidateQueries({ queryKey: STORE_IDENTITY_KEY }),
    ]);
  };

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <LayoutTemplate className="size-5" />
        </span>
        <div>
          <h3 className="font-semibold">Template da loja</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {allowed
              ? "Escolha o visual da vitrine. Produtos, banners e cores continuam os mesmos."
              : "Seu plano usa o template Clássico. A troca de template faz parte do plano Venda+."}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {OPTIONS.map((o) => {
          const isActive = active === o.id;
          const locked = !allowed && o.id !== "classico";
          return (
            <div
              key={o.id}
              className={`flex flex-col gap-2 rounded-lg border-2 p-3 ${isActive ? "border-emerald-500 bg-emerald-50/50" : "border-border"}`}
            >
              <Thumb id={o.id} />
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{o.name}</p>
                {isActive && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <Check className="size-3.5" /> Em uso
                  </span>
                )}
                {locked && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                    <Lock className="size-3.5" /> Venda+
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">{o.text}</p>
              {allowed && !isActive && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving !== null}
                  onClick={() => void choose(o.id)}
                >
                  {saving === o.id ? "Aplicando…" : "Usar este"}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
