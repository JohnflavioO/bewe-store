import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  LayoutDashboard,
  Search,
  TrendingUp,
  type LucideIcon,
  Globe,
  ExternalLink,
  LogOut,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { slugify, validateSlug } from "@/lib/storeSlug";
import { storeAddress } from "@/lib/platformHost";
import { CentralPlans } from "@/components/central/CentralPlans";
import { CentralBilling } from "@/components/central/CentralBilling";
import { StoreSubscription } from "@/components/central/StoreSubscription";
import {
  SETUP_FEE,
  SUBSCRIPTION,
  usePlans,
  type SetupFeeStatus,
  type SubscriptionStatus,
} from "@/lib/plans";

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
  /** Domínios próprios cadastrados que ainda esperam o DNS. */
  pending_domains: string[];
  /** Taxa de implantação pedida no cadastro. */
  setup_fee_status?: SetupFeeStatus;
  /** Assinatura com cartão na Stone. */
  subscribed?: boolean;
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
    pending_domains: s.pending_domains ?? [],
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

type Section = "visao" | "lojas" | "planos" | "pagamentos";
const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "visao", label: "Visão geral", icon: LayoutDashboard },
  { id: "lojas", label: "Lojas", icon: Store },
  { id: "planos", label: "Planos", icon: CreditCard },
  { id: "pagamentos", label: "Pagamentos", icon: Wallet },
];
const DAY = 86_400_000;

/** Dias até a data (negativo = já passou). */
const daysUntil = (iso: string | null) =>
  iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / DAY) : null;

function CentralDashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: CENTRAL_STORES_KEY, queryFn: fetchStores, retry: false });
  const [section, setSection] = useState<Section>("visao");
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    void getSupabase()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);

  const signOut = async () => {
    qc.clear();
    await getSupabase().auth.signOut();
    await navigate({ to: "/central/entrar", replace: true });
  };

  return (
    <div className="min-h-screen bg-secondary lg:flex">
      <aside className="flex flex-col bg-[#0b1220] text-slate-300 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0">
        <div className="flex items-center justify-between gap-3 px-5 py-5 lg:block">
          <a href="/" aria-label="Site da Shopconect">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1058}
              height={236}
              className="h-7 w-auto"
            />
          </a>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:mt-3">
            Central da plataforma
          </p>
        </div>
        <nav
          aria-label="Central"
          className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:pb-0"
        >
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              aria-current={section === id ? "page" : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                section === id
                  ? "bg-[#1fcf96]/15 text-[#1fcf96]"
                  : "hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon className="size-[18px]" /> {label}
            </button>
          ))}
        </nav>
        <div className="hidden border-t border-white/10 p-4 lg:block">
          <a
            href="/"
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/5 hover:text-white"
          >
            <Globe className="size-4" /> Site da Shopconect
          </a>
          <p className="mt-3 truncate px-2 text-xs text-slate-500" title={email}>
            {email}
          </p>
          <button
            onClick={() => void signOut()}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/5 hover:text-white"
          >
            <LogOut className="size-4" /> Sair
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-6 py-5">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Central · Shopconect</p>
            <h1 className="text-[22px] font-bold tracking-tight">
              {SECTIONS.find((s) => s.id === section)?.label}
            </h1>
          </div>
          <button
            onClick={() => void signOut()}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold lg:hidden"
          >
            <LogOut className="size-4" /> Sair
          </button>
        </header>
        <main className="mx-auto max-w-[1200px] space-y-6 p-6">
          {stores.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {stores.error && (
            <p className="rounded-xl border bg-card p-5 text-sm text-destructive">
              {(stores.error as Error).message}
            </p>
          )}
          {stores.data && section === "visao" && (
            <Overview rows={stores.data} onOpen={setSection} />
          )}
          {stores.data && section === "lojas" && <StoresSection rows={stores.data} />}
          {section === "planos" && <CentralPlans />}
          {section === "pagamentos" && <CentralBilling />}
        </main>
      </div>
    </div>
  );
}

/** Indicadores da plataforma e lojas que pedem atenção. */
function Overview({ rows, onOpen }: { rows: CentralStore[]; onOpen: (s: Section) => void }) {
  const plans = usePlans();
  const price = useMemo(
    () => new Map((plans.data ?? []).map((p) => [p.id, p.price_monthly])),
    [plans.data],
  );
  const live = rows.filter((s) => s.status === "active");
  const paying = live.filter((s) => s.subscription_status === "active");
  const trialing = live.filter((s) => s.subscription_status === "trialing");
  const pastDue = live.filter((s) => s.subscription_status === "past_due");
  const mrr = paying.reduce((sum, s) => sum + (s.plan_id ? (price.get(s.plan_id) ?? 0) : 0), 0);

  const attention = rows
    .filter((s) => s.status !== "canceled")
    .map((s) => {
      if (s.subscription_status === "past_due")
        return { store: s, tone: "text-amber-800 bg-amber-50", text: "Pagamento atrasado" };
      const trial = daysUntil(s.trial_ends_at);
      if (s.subscription_status === "trialing" && trial !== null && trial <= 7)
        return {
          store: s,
          tone: trial < 0 ? "text-red-700 bg-red-50" : "text-sky-700 bg-sky-50",
          text:
            trial < 0
              ? `Teste vencido há ${-trial} dia${trial === -1 ? "" : "s"}`
              : trial === 0
                ? "Teste vence hoje"
                : `Teste vence em ${trial} dia${trial === 1 ? "" : "s"}`,
        };
      const paid = daysUntil(s.current_period_end);
      if (s.subscription_status === "active" && paid !== null && paid <= 5)
        return {
          store: s,
          tone: paid < 0 ? "text-red-700 bg-red-50" : "text-sky-700 bg-sky-50",
          text:
            paid < 0 ? "Período pago terminou" : `Renova em ${paid} dia${paid === 1 ? "" : "s"}`,
        };
      return null;
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);

  const recent = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={Store}
          label="Lojas no ar"
          value={String(live.length)}
          hint={`${rows.length} no total`}
        />
        <Kpi
          icon={Clock}
          label="Em teste grátis"
          value={String(trialing.length)}
          hint="ainda não pagam"
        />
        <Kpi
          icon={AlertTriangle}
          label="Pagamento atrasado"
          value={String(pastDue.length)}
          hint="precisam de contato"
          warn={pastDue.length > 0}
        />
        <Kpi
          icon={TrendingUp}
          label="Receita mensal"
          value={brl(mrr)}
          hint={`${paying.length} loja${paying.length === 1 ? "" : "s"} em dia`}
          highlight
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card shadow-sm">
          <div className="border-b px-5 py-4">
            <h2 className="text-base font-bold">Pede atenção</h2>
            <p className="text-sm text-muted-foreground">
              Testes acabando, renovações próximas e pagamentos atrasados.
            </p>
          </div>
          {attention.length === 0 ? (
            <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-[#1fcf96]" /> Nada pendente agora.
            </p>
          ) : (
            <ul className="divide-y">
              {attention.map(({ store, tone, text }) => (
                <li key={store.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{store.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {store.plan_name ?? "sem plano"}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}
                  >
                    {text}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <div>
              <h2 className="text-base font-bold">Lojas mais recentes</h2>
              <p className="text-sm text-muted-foreground">Últimas lojas criadas.</p>
            </div>
            <button
              onClick={() => onOpen("lojas")}
              className="text-sm font-semibold text-emerald-700 hover:underline"
            >
              Ver todas
            </button>
          </div>
          <ul className="divide-y">
            {recent.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {storeAddress(s.slug)} · desde {date(s.created_at)}
                  </p>
                </div>
                {s.subscription_status && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${SUBSCRIPTION[s.subscription_status].tone}`}
                  >
                    {SUBSCRIPTION[s.subscription_status].label}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  warn,
  highlight,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  warn?: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-5 shadow-sm ${highlight ? "border-transparent bg-[#0b1220] text-white" : "bg-card"}`}
    >
      <div className="flex items-center justify-between">
        <p
          className={`text-sm font-medium ${highlight ? "text-slate-300" : "text-muted-foreground"}`}
        >
          {label}
        </p>
        <span
          className={`flex size-8 items-center justify-center rounded-lg ${
            warn
              ? "bg-amber-50 text-amber-700"
              : highlight
                ? "bg-[#1fcf96]/15 text-[#1fcf96]"
                : "bg-emerald-50 text-emerald-700"
          }`}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className={`mt-1 text-xs ${highlight ? "text-slate-400" : "text-muted-foreground"}`}>
        {hint}
      </p>
    </div>
  );
}

const FILTERS: { id: "todas" | SubscriptionStatus | "suspended"; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "trialing", label: "Em teste" },
  { id: "active", label: "Em dia" },
  { id: "past_due", label: "Atrasadas" },
  { id: "courtesy", label: "Cortesia" },
  { id: "suspended", label: "Suspensas" },
];

function StoresSection({ rows }: { rows: CentralStore[] }) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("todas");
  const term = query.trim().toLowerCase();
  const shown = rows.filter(
    (s) =>
      (filter === "todas" ||
        (filter === "suspended" ? s.status === "suspended" : s.subscription_status === filter)) &&
      (!term ||
        s.name.toLowerCase().includes(term) ||
        s.slug.includes(term) ||
        s.members.some((m) => m.email.toLowerCase().includes(term))),
  );

  return (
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
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome, endereço ou e-mail"
            className="pl-9"
            aria-label="Buscar lojas"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                filter === f.id
                  ? "bg-[#0b1220] text-white"
                  : "bg-secondary text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 && (
        <p className="px-5 py-8 text-sm text-muted-foreground">Nenhuma loja encontrada.</p>
      )}
      <ul className="divide-y">
        {shown.map((store) => (
          <StoreItem key={store.id} store={store} />
        ))}
      </ul>
    </section>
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
            {store.setup_fee_status && store.setup_fee_status !== "none" && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${SETUP_FEE[store.setup_fee_status].tone}`}
              >
                {SETUP_FEE[store.setup_fee_status].label}
              </span>
            )}
            {store.subscribed && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                Cartão na Stone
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
            key={`${store.plan_id}-${store.subscription_status}-${store.trial_ends_at}-${store.current_period_end}-${store.setup_fee_status}`}
            storeId={store.id}
            planId={store.plan_id}
            status={store.subscription_status}
            trialEndsAt={store.trial_ends_at}
            periodEnd={store.current_period_end}
            setupFee={store.setup_fee_status ?? "none"}
          />
        </div>
      )}
      {open && <StoreTeam store={store} />}
      {open && !isBewe && <DeleteStore store={store} />}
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
        {store.pending_domains.length > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-800">
            <Clock className="size-3.5" /> {store.pending_domains.join(", ")} · aguardando DNS
          </p>
        )}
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

/** Exclui a loja de vez. Só loja sem pedidos; com pedidos, a Central suspende. */
function DeleteStore({ store }: { store: { id: string; slug: string; name: string } }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [asking, setAsking] = useState(false);

  const remove = async () => {
    setDeleting(true);
    const { error } = await getSupabase().rpc("platform_delete_store", {
      p_store: store.id,
      p_slug: confirm.trim(),
    });
    setDeleting(false);
    if (error) return void toast.error(error.message);
    toast.success(`Loja "${store.name}" excluída.`);
    await qc.invalidateQueries({ queryKey: ["central"] });
  };

  return (
    <div className="mt-4 rounded-lg border border-red-200 bg-red-50/50 p-4">
      <p className="text-sm font-semibold text-red-800">Excluir loja</p>
      <p className="mt-1 text-xs text-red-700/80">
        Apaga a loja, os produtos, as configurações e a assinatura. Não dá para desfazer. Loja com
        pedidos não pode ser excluída: use "Suspensa" na situação da loja.
      </p>
      {asking ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={`Digite ${store.slug} para confirmar`}
            className="h-9 max-w-xs bg-white"
            aria-label="Endereço da loja para confirmar a exclusão"
          />
          <Button
            size="sm"
            variant="destructive"
            disabled={deleting || confirm.trim() !== store.slug}
            onClick={() => void remove()}
          >
            {deleting ? "Excluindo…" : "Excluir de vez"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
            Cancelar
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="mt-3 border-red-300 text-red-700 hover:bg-red-100"
          onClick={() => setAsking(true)}
        >
          Excluir loja
        </Button>
      )}
    </div>
  );
}
