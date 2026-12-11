import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase } from "@/lib/supabase";
import { useMyStorePlan } from "@/lib/myStorePlan";
import { storeAddress } from "@/lib/platformHost";
import type { DnsRecord } from "@/lib/customDomain";

type DomainState = {
  vercelConfigured: boolean;
  domain: string | null;
  active: boolean;
  hosts: {
    hostname: string;
    active: boolean;
    misconfigured: boolean | null;
    verification: { type: string; domain: string; value: string }[];
  }[];
  records: DnsRecord[];
};

const KEY = ["admin", "custom-domain"] as const;

async function api(method: "GET" | "POST" | "DELETE", body?: object): Promise<DomainState> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sua sessão expirou. Entre novamente no painel.");
  const res = await fetch("/api/admin/domain", {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : null,
  });
  const json = (await res.json().catch(() => ({}))) as DomainState & { error?: string };
  if (!res.ok) throw new Error(json.error || "Não foi possível concluir agora.");
  return json;
}

function CopyValue({ value }: { value: string }) {
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(() => toast.success("Copiado."))
      }
      className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-1 font-mono text-[13px] hover:bg-slate-200"
      title="Copiar"
    >
      {value} <Copy className="size-3.5 text-slate-500" />
    </button>
  );
}

export function AdminDomainSettings() {
  const qc = useQueryClient();
  const plan = useMyStorePlan();
  const state = useQuery({ queryKey: KEY, queryFn: () => api("GET"), retry: false });
  const [input, setInput] = useState("");
  const save = (data: DomainState) => qc.setQueryData(KEY, data);

  const add = useMutation({
    mutationFn: (domain: string) => api("POST", { action: "add", domain }),
    onSuccess: (data) => {
      save(data);
      setInput("");
      toast.success("Domínio cadastrado. Agora configure o DNS.");
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const verify = useMutation({
    mutationFn: () => api("POST", { action: "verify" }),
    onSuccess: (data) => {
      save(data);
      void qc.invalidateQueries({ queryKey: ["admin", "my-store-plan"] });
      if (data.active) toast.success("Domínio ativo! Sua loja já abre nele.");
      else
        toast.info("O DNS ainda não está pronto. Pode levar algumas horas; tente de novo depois.");
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const remove = useMutation({
    mutationFn: () => api("DELETE"),
    onSuccess: (data) => {
      save(data);
      toast.success("Domínio removido. A loja segue no endereço automático.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!input.trim()) return void toast.error("Digite o domínio.");
    add.mutate(input);
  };

  const slug = plan.data?.store_slug;
  const data = state.data;

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="text-base font-bold">Endereço automático</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Sua loja sempre funciona neste endereço, com ou sem domínio próprio.
        </p>
        {slug && (
          <a
            href={`https://${storeAddress(slug)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-2 font-semibold text-emerald-700 hover:underline"
          >
            <Globe className="size-4" /> {storeAddress(slug)} <ExternalLink className="size-3.5" />
          </a>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="text-base font-bold">Domínio próprio</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use um endereço seu, como <strong>minhaloja.com.br</strong>. Você compra o domínio em
          sites como Registro.br ou Hostinger e liga aqui.
        </p>

        {state.isLoading && (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Carregando…
          </p>
        )}
        {state.error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {(state.error as Error).message}
          </p>
        )}

        {data && !data.domain && (
          <form onSubmit={submit} className="mt-4 space-y-2">
            <Label htmlFor="custom-domain">Seu domínio</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="custom-domain"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="minhaloja.com.br"
                className="min-w-[220px] flex-1"
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="submit" disabled={add.isPending || !data.vercelConfigured}>
                {add.isPending ? <LoaderCircle className="size-4 animate-spin" /> : "Conectar"}
              </Button>
            </div>
            {!data.vercelConfigured && (
              <p className="text-sm text-amber-800">
                O domínio próprio ainda não foi liberado na plataforma. Fale com a equipe
                Shopconect.
              </p>
            )}
          </form>
        )}

        {data?.domain && (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <p className="flex items-center gap-2 text-lg font-bold">
                  {data.domain}
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${
                      data.active
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-amber-50 text-amber-800 ring-amber-200"
                    }`}
                  >
                    {data.active ? "Ativo" : "Aguardando DNS"}
                  </span>
                </p>
                {data.active ? (
                  <a
                    href={`https://${data.domain}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-sm text-emerald-700 hover:underline"
                  >
                    Abrir a loja <ExternalLink className="size-3.5" />
                  </a>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Configure o DNS abaixo e clique em “Verificar”.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => verify.mutate()}
                  disabled={verify.isPending}
                  className="gap-2"
                >
                  {verify.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <RefreshCw className="size-4" />
                  )}
                  Verificar
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (
                      window.confirm(`Remover ${data.domain}? A loja segue no endereço automático.`)
                    )
                      remove.mutate();
                  }}
                  disabled={remove.isPending}
                  aria-label="Remover domínio"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>

            {!data.active && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">
                  Configure o DNS onde você comprou o domínio
                </h3>
                <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                  <li>
                    Entre no site onde comprou o domínio (Registro.br, Hostinger, GoDaddy…) e abra a
                    área de <strong>DNS</strong> do domínio.
                  </li>
                  <li>Crie os registros da tabela abaixo (apague registros antigos iguais).</li>
                  <li>
                    Volte aqui e clique em <strong>Verificar</strong>. A mudança pode levar de
                    minutos a algumas horas.
                  </li>
                </ol>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-secondary text-left text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Tipo</th>
                        <th className="px-3 py-2">Nome</th>
                        <th className="px-3 py-2">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.records.map((r) => (
                        <tr key={`${r.type}-${r.name}`}>
                          <td className="px-3 py-2 font-semibold">{r.type}</td>
                          <td className="px-3 py-2">
                            <CopyValue value={r.name} />
                          </td>
                          <td className="px-3 py-2">
                            <CopyValue value={r.value} />
                          </td>
                        </tr>
                      ))}
                      {data.hosts.flatMap((h) =>
                        h.verification.map((v) => (
                          <tr key={`${v.type}-${v.domain}`}>
                            <td className="px-3 py-2 font-semibold">{v.type}</td>
                            <td className="px-3 py-2">
                              <CopyValue value={v.domain} />
                            </td>
                            <td className="px-3 py-2">
                              <CopyValue value={v.value} />
                            </td>
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted-foreground">
                  No campo “Nome”, o símbolo @ significa o próprio domínio (em alguns sites, deixe o
                  campo vazio).
                </p>
              </div>
            )}

            {data.hosts.length > 1 && (
              <ul className="space-y-1 text-sm">
                {data.hosts.map((h) => (
                  <li key={h.hostname} className="flex items-center gap-2">
                    {h.active ? (
                      <CheckCircle2 className="size-4 text-emerald-600" />
                    ) : (
                      <span className="size-4 rounded-full border-2 border-amber-400" />
                    )}
                    {h.hostname}
                    <span className="text-xs text-muted-foreground">
                      {h.active ? "ativo" : "aguardando DNS"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
