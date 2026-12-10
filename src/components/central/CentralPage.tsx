import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  ChevronDown,
  Globe,
  ExternalLink,
  LogOut,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { slugify, validateSlug } from "@/lib/storeSlug";
import { storeAddress } from "@/lib/platformHost";
import { CentralPlans } from "@/components/central/CentralPlans";
import { StoreSubscription } from "@/components/central/StoreSubscription";
import { SUBSCRIPTION, type SubscriptionStatus } from "@/lib/plans";

type Member = { user_id: string; email: string; role: "owner" | "admin" };
type StoreStatus = "active" | "suspended" | "canceled";
export type CentralStore = {
  id: string;
  slug: string;
  name: string;
  status: StoreStatus;
  created_at: string;
  products: number;
  published_products: number;
  paid_orders: number;
  paid_total: number;
  members: Member[];
  domains: string[];
  plan_id: string | null;
  plan_name: string | null;
  subscription_status: SubscriptionStatus | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
};

const MIGRATION = "20261218120000_central_da_plataforma";
export const CENTRAL_STORES_KEY = ["central", "stores"] as const;
const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";

const STATUS: Record<StoreStatus, { label: string; tone: string }> = {
  active: { label: "Ativa", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  suspended: { label: "Suspensa", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  canceled: { label: "Cancelada", tone: "bg-slate-100 text-slate-600 ring-slate-200" },
};
const ROLE = { owner: "Dono", admin: "Administrador" } as const;

const brl = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Erro do banco em português para a Central. */
function friendly(error: { code?: string; message?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (
    error?.code === "PGRST202" ||
    /platform_stores_overview|platform_add_store_member/.test(message)
  )
    return `Rode a atualização ${MIGRATION} no Supabase antes.`;
  if (error?.code === "23505" || /stores_slug_key/.test(message))
    return "Esse endereço já está em uso.";
  if (/stores_slug_reserved/.test(message)) return "Esse endereço é reservado. Escolha outro.";
  if (/stores_slug_format/.test(message)) return "Endereço inválido.";
  if (/stores_name_length/.test(message)) return "O nome precisa ter de 2 a 80 caracteres.";
  return message || "Não foi possível concluir. Tente de novo.";
}

async function fetchStores(): Promise<CentralStore[]> {
  const { data, error } = await getSupabase().rpc("platform_stores_overview");
  if (error) throw new Error(friendly(error));
  return ((data ?? []) as CentralStore[]).map((s) => ({
    ...s,
    paid_total: Number(s.paid_total ?? 0),
    members: s.members ?? [],
    domains: s.domains ?? [],
  }));
}

/** Só o super admin (tabela platform_admins) passa daqui. */
function useCentralAccess() {
  const [state, setState] = useState<"checking" | "login" | "denied" | "ok">("checking");
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!isSupabaseConfigured()) return alive && setState("login");
      const sb = getSupabase();
      const { data } = await sb.auth.getSession();
      if (!data.session) return alive && setState("login");
      const { data: isPlatformAdmin } = await sb.rpc("is_platform_admin");
      if (alive) setState(isPlatformAdmin === true ? "ok" : "denied");
    })().catch(() => alive && setState("denied"));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function CentralPage() {
  const access = useCentralAccess();
  useEffect(() => {
    document.documentElement.classList.add("admin-neutral");
    return () => document.documentElement.classList.remove("admin-neutral");
  }, []);

  if (access === "checking") return <Notice title="Verificando acesso…" text="Só um instante." />;
  if (access === "login") return <Navigate to="/central/entrar" replace />;
  if (access === "denied")
    return (
      <Notice
        title="Acesso restrito"
        text="Esta conta não é administradora da plataforma."
        action={
          <Link to="/central/entrar" className="font-semibold text-sidebar-primary underline">
            Entrar com outra conta
          </Link>
        }
      />
    );
  return <CentralDashboard />;
}

function Notice({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
        <ShieldCheck className="mx-auto size-8 text-sidebar-primary" />
        <h1 className="mt-3 text-lg font-bold">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        {action && <div className="mt-4 text-sm">{action}</div>}
      </div>
    </div>
  );
}

function CentralDashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: CENTRAL_STORES_KEY, queryFn: fetchStores, retry: false });
  const [creating, setCreating] = useState(false);
  const rows = useMemo(() => stores.data ?? [], [stores.data]);
  const totals = useMemo(
    () => ({
      stores: rows.length,
      active: rows.filter((s) => s.status === "active").length,
      suspended: rows.filter((s) => s.status === "suspended").length,
      revenue: rows.reduce((sum, s) => sum + s.paid_total, 0),
    }),
    [rows],
  );
  const signOut = async () => {
    qc.clear();
    await getSupabase().auth.signOut();
    await navigate({ to: "/central/entrar", replace: true });
  };

  return (
    <div className="min-h-screen bg-secondary">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-sidebar-primary text-white">
              <Building2 className="size-5" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                Shopconect
              </p>
              <h1 className="text-[22px] font-bold tracking-tight">Central de lojas</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-slate-700 shadow-xs hover:bg-secondary"
            >
              <Globe className="size-4" /> Site da Shopconect
            </a>
            <button
              onClick={() => void signOut()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-graphite px-3 text-sm font-semibold text-graphite-foreground hover:bg-sidebar-primary"
            >
              <LogOut className="size-4" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] space-y-6 p-6">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Lojas" value={String(totals.stores)} tone="text-sky-700 bg-sky-50" />
          <Metric
            label="Ativas"
            value={String(totals.active)}
            tone="text-emerald-700 bg-emerald-50"
          />
          <Metric
            label="Suspensas"
            value={String(totals.suspended)}
            tone="text-amber-800 bg-amber-50"
          />
          <Metric
            label="Vendas pagas"
            value={brl(totals.revenue)}
            tone="text-violet-700 bg-violet-50"
          />
        </section>

        <CentralPlans />

        <section className="rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
            <div>
              <h2 className="text-base font-bold">Lojas da plataforma</h2>
              <p className="text-sm text-muted-foreground">
                Crie lojas, defina quem administra cada uma e suspenda quando precisar.
              </p>
            </div>
            <Button onClick={() => setCreating((v) => !v)} className="gap-2">
              <Plus className="size-4" /> Nova loja
            </Button>
          </div>
          {creating && <NewStoreForm onDone={() => setCreating(false)} />}
          {stores.isLoading && (
            <p className="px-5 py-8 text-sm text-muted-foreground">Carregando lojas…</p>
          )}
          {stores.error && (
            <p className="px-5 py-8 text-sm text-destructive">{(stores.error as Error).message}</p>
          )}
          <ul className="divide-y">
            {rows.map((store) => (
              <StoreItem key={store.id} store={store} />
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className={`mt-2 inline-block rounded-lg px-2 py-0.5 text-2xl font-bold ${tone}`}>
        {value}
      </p>
    </div>
  );
}

function NewStoreForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const finalSlug = slugEdited ? slug : slugify(name);
  const slugError = finalSlug ? validateSlug(finalSlug) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) return void toast.error("Informe o nome da loja.");
    if (!finalSlug || slugError)
      return void toast.error(slugError ?? "Informe o endereço da loja.");
    setSaving(true);
    try {
      const sb = getSupabase();
      const { data, error } = await sb
        .from("stores")
        .insert({ name: name.trim(), slug: finalSlug })
        .select("id")
        .single();
      if (error) throw new Error(friendly(error));
      if (ownerEmail.trim()) {
        const { error: memberError } = await sb.rpc("platform_add_store_member", {
          p_store: (data as { id: string }).id,
          p_email: ownerEmail.trim(),
          p_role: "owner",
        });
        if (memberError)
          toast.error(`Loja criada, mas o dono não foi adicionado: ${friendly(memberError)}`);
      }
      toast.success(`Loja "${name.trim()}" criada.`);
      await qc.invalidateQueries({ queryKey: CENTRAL_STORES_KEY });
      onDone();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-4 border-b bg-secondary/50 px-5 py-5 md:grid-cols-3"
    >
      <div className="space-y-1.5">
        <Label htmlFor="store-name">Nome da loja</Label>
        <Input
          id="store-name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Loja da Ana"
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="store-slug">Endereço (subdomínio)</Label>
        <Input
          id="store-slug"
          value={finalSlug}
          maxLength={40}
          onChange={(e) => {
            setSlugEdited(true);
            setSlug(e.target.value.toLowerCase());
          }}
          placeholder="loja-da-ana"
          aria-invalid={Boolean(slugError)}
        />
        <p className={`text-xs ${slugError ? "text-destructive" : "text-muted-foreground"}`}>
          {slugError ?? "Será usado no endereço da loja quando os domínios forem ativados."}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="store-owner">E-mail do dono (opcional)</Label>
        <Input
          id="store-owner"
          type="email"
          value={ownerEmail}
          onChange={(e) => setOwnerEmail(e.target.value)}
          placeholder="dono@email.com"
        />
        <p className="text-xs text-muted-foreground">A pessoa precisa já ter conta no site.</p>
      </div>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" disabled={saving}>
          {saving ? "Criando…" : "Criar loja"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function StoreItem({ store }: { store: CentralStore }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const isBewe = store.id === BEWE_STORE_ID;
  const owners = store.members.filter((m) => m.role === "owner");
  // Endereço principal cadastrado ou, sem ele, o automático <endereço>.shopconect.com.br.
  const address = store.domains[0] ?? storeAddress(store.slug);

  const setStatus = async (status: StoreStatus) => {
    if (status === store.status) return;
    const warn =
      status === "suspended"
        ? `Suspender "${store.name}"? A loja some do ar e a equipe continua entrando no painel.`
        : status === "canceled"
          ? `Cancelar "${store.name}"? A loja some do ar e a equipe perde o acesso ao painel.`
          : null;
    if (warn && !window.confirm(warn)) return;
    setBusy(true);
    const { error } = await getSupabase().from("stores").update({ status }).eq("id", store.id);
    setBusy(false);
    if (error) return void toast.error(friendly(error));
    toast.success(`Loja ${STATUS[status].label.toLowerCase()}.`);
    await qc.invalidateQueries({ queryKey: CENTRAL_STORES_KEY });
  };

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-slate-600">
          <Store className="size-5" />
        </span>
        <div className="min-w-[180px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{store.name}</p>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${STATUS[store.status].tone}`}
            >
              {STATUS[store.status].label}
            </span>
            {store.subscription_status && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${SUBSCRIPTION[store.subscription_status].tone}`}
              >
                {SUBSCRIPTION[store.subscription_status].label}
                {store.subscription_status === "trialing" &&
                  store.trial_ends_at &&
                  ` até ${date(store.trial_ends_at)}`}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {store.slug} · {store.plan_name ?? "sem plano"} · desde {date(store.created_at)}
            {owners.length > 0 && ` · dono: ${owners.map((o) => o.email).join(", ")}`}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-4 text-sm">
          <Stat label="Produtos" value={`${store.published_products}/${store.products}`} />
          <Stat label="Pedidos pagos" value={String(store.paid_orders)} />
          <Stat label="Vendido" value={brl(store.paid_total)} />
        </dl>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor={`status-${store.id}`}>
            Status de {store.name}
          </label>
          <select
            id={`status-${store.id}`}
            value={store.status}
            disabled={busy || isBewe}
            title={isBewe ? "A Bewê é a loja principal e fica sempre ativa." : undefined}
            onChange={(e) => void setStatus(e.target.value as StoreStatus)}
            className="h-9 rounded-lg border border-border bg-card px-2 text-sm font-medium disabled:opacity-60"
          >
            {(Object.keys(STATUS) as StoreStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS[s].label}
              </option>
            ))}
          </select>
          <a
            href={`https://${address}/admin`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-secondary"
          >
            <ExternalLink className="size-4" /> Painel da loja
          </a>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            <Users className="size-4" /> Plano e equipe ({store.members.length})
            <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </Button>
        </div>
      </div>
      {open && (
        <div className="mt-4 rounded-lg border bg-secondary/40 p-4">
          <StoreSubscription
            key={`${store.plan_id}-${store.subscription_status}-${store.trial_ends_at}-${store.current_period_end}`}
            storeId={store.id}
            planId={store.plan_id}
            status={store.subscription_status}
            trialEndsAt={store.trial_ends_at}
            periodEnd={store.current_period_end}
          />
        </div>
      )}
      {open && <StoreTeam store={store} />}
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function StoreTeam({ store }: { store: CentralStore }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "admin">("admin");
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: CENTRAL_STORES_KEY });

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return void toast.error("Informe o e-mail.");
    setSaving(true);
    const { error } = await getSupabase().rpc("platform_add_store_member", {
      p_store: store.id,
      p_email: email.trim(),
      p_role: role,
    });
    setSaving(false);
    if (error) return void toast.error(friendly(error));
    toast.success("Acesso liberado ao painel da loja.");
    setEmail("");
    await refresh();
  };

  const remove = async (member: Member) => {
    if (!window.confirm(`Tirar o acesso de ${member.email} ao painel de "${store.name}"?`)) return;
    const { error } = await getSupabase().rpc("platform_remove_store_member", {
      p_store: store.id,
      p_user: member.user_id,
    });
    if (error) return void toast.error(friendly(error));
    toast.success("Acesso removido.");
    await refresh();
  };

  return (
    <div className="mt-4 grid gap-4 rounded-lg border bg-secondary/40 p-4 md:grid-cols-2">
      <div>
        <h3 className="text-sm font-semibold">Quem administra</h3>
        {store.members.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Ninguém ainda.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {store.members.map((m) => (
              <li
                key={m.user_id}
                className="flex items-center justify-between gap-2 rounded-md bg-card px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">
                  {m.email} <span className="text-xs text-muted-foreground">· {ROLE[m.role]}</span>
                </span>
                <button
                  onClick={() => void remove(m)}
                  className="text-slate-400 hover:text-destructive"
                  aria-label={`Remover ${m.email}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Globe className="size-3.5" />{" "}
          {[...new Set([...store.domains, storeAddress(store.slug)])].join(", ")}
        </p>
      </div>
      <form onSubmit={add} className="space-y-2">
        <h3 className="text-sm font-semibold">Dar acesso ao painel</h3>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="e-mail da conta"
          aria-label="E-mail da conta"
        />
        <div className="flex gap-2">
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "owner" | "admin")}
            className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
            aria-label="Papel"
          >
            <option value="admin">Administrador</option>
            <option value="owner">Dono</option>
          </select>
          <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
            <UserPlus className="size-4" /> {saving ? "Liberando…" : "Liberar acesso"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          A pessoa precisa já ter conta no site. Ela entra pelo login do painel.
        </p>
      </form>
    </div>
  );
}
