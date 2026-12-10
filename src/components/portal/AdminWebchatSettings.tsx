import { useEffect, useMemo, useState } from "react";
import { adminStoreId } from "@/lib/currentStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, LoaderCircle, MessageCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { ensureAdminSession, friendlyAdminError } from "@/lib/adminSession";
import { parseWebchatEmbed } from "@/lib/webchatEmbed";
import { Button } from "@/components/ui/button";

type WebchatRow = { embed_code: string; is_active: boolean; updated_at: string | null };
const MIGRATION = "20261203100000_storefront_webchat.sql";
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /storefront_webchat/.test(error.message ?? ""));

export function AdminWebchatSettings() {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [active, setActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const current = useQuery({
    queryKey: ["admin", "storefront-webchat"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_webchat")
        .select("embed_code,is_active,updated_at")
        .eq("store_id", await adminStoreId())
        .maybeSingle();
      if (isMissingTable(error)) return "missing" as const;
      if (error) throw error;
      return (data as WebchatRow | null) ?? { embed_code: "", is_active: false, updated_at: null };
    },
    retry: false,
  });
  useEffect(() => {
    if (current.data && current.data !== "missing") {
      setCode(current.data.embed_code);
      setActive(current.data.is_active);
    }
  }, [current.data]);

  const parsed = useMemo(
    () => (typeof document === "undefined" ? null : parseWebchatEmbed(code)),
    [code],
  );
  const hasCode = code.trim().length > 0;
  const valid = !!parsed && parsed.errors.length === 0 && parsed.scripts.length > 0;

  const save = async () => {
    if (active && !valid) {
      toast.error("Corrija o código antes de ativar o webchat.");
      return;
    }
    if (hasCode && parsed?.errors.length) {
      toast.error(parsed.errors[0]);
      return;
    }
    setSaving(true);
    try {
      const session = await ensureAdminSession(getSupabase());
      const { error } = await getSupabase()
        .from("storefront_webchat")
        .update({
          embed_code: code.trim(),
          is_active: active && hasCode,
          updated_at: new Date().toISOString(),
          updated_by: session.user.id,
        })
        .eq("store_id", await adminStoreId());
      if (error) throw error;
      toast.success(
        active && hasCode ? "Webchat salvo e ativo na loja." : "Webchat salvo (desativado).",
      );
      await qc.invalidateQueries({ queryKey: ["admin", "storefront-webchat"] });
      await qc.invalidateQueries({ queryKey: ["storefront-webchat"] });
    } catch (error) {
      toast.error(friendlyAdminError(error, "Não foi possível salvar o webchat."));
    } finally {
      setSaving(false);
    }
  };

  if (current.isPending)
    return <p className="text-sm text-muted-foreground">Carregando configuração do webchat…</p>;
  if (current.data === "missing") {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-semibold">Falta preparar o banco para o webchat.</p>
        <p className="mt-1">
          Aplique no Supabase (SQL Editor) a migração{" "}
          <code className="rounded bg-white px-1">{MIGRATION}</code> e recarregue esta página.
        </p>
      </div>
    );
  }
  if (current.isError)
    return (
      <p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
        {friendlyAdminError(current.error, "Não foi possível carregar o webchat.")}
      </p>
    );

  const updatedAt = current.data?.updated_at
    ? new Date(current.data.updated_at).toLocaleString("pt-BR")
    : null;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
            <MessageCircle className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold">Webchat de atendimento (Tendidesk)</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              No painel do Tendidesk, copie o código de instalação do webchat (o trecho com{" "}
              <code>&lt;script&gt;</code>) e cole abaixo. Ele é carregado em todas as páginas da
              loja, exceto no painel administrativo.
            </p>
          </div>
        </div>

        <label className="mt-5 block text-sm font-medium">
          Código de instalação
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={10}
            spellCheck={false}
            placeholder={'<script src="https://..."></script>'}
            className="mt-1.5 w-full rounded-lg border bg-background px-3 py-2.5 font-mono text-xs leading-5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </label>

        {hasCode &&
          parsed &&
          (parsed.errors.length ? (
            <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <p className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4" />O código não pode ser usado assim:
              </p>
              <ul className="mt-1 list-disc pl-6">
                {parsed.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="size-4" />
                Código reconhecido
              </p>
              <p className="mt-1">
                {parsed.scripts.length} script(s)
                {parsed.hosts.length ? ` carregado(s) de ${parsed.hosts.join(", ")}` : ""}. Confirme
                que é o domínio do Tendidesk.
              </p>
            </div>
          ))}

        <label className="mt-4 flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            disabled={!hasCode}
          />
          Exibir o webchat na loja
        </label>
        <p className="mt-1 text-xs text-muted-foreground">
          Desmarque para tirar o chat do ar sem apagar o código. Alterações aparecem para os
          visitantes no próximo carregamento da página.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? (
              <LoaderCircle className="mr-2 size-4 animate-spin" />
            ) : (
              <Save className="mr-2 size-4" />
            )}
            Salvar webchat
          </Button>
          {updatedAt && (
            <span className="text-xs text-muted-foreground">Última alteração: {updatedAt}</span>
          )}
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${current.data?.is_active ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}
          >
            {current.data?.is_active ? "Ativo na loja" : "Desativado"}
          </span>
        </div>
      </section>
      <p className="text-xs text-muted-foreground">
        Segurança: só administradores alteram este código, ele só aceita scripts por HTTPS e não é
        carregado no painel administrativo. Cole apenas códigos fornecidos pelo próprio Tendidesk.
      </p>
    </div>
  );
}
