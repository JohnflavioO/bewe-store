import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Store,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { BEWE_STORE_ID } from "@/lib/currentStore";
import { planAlert, useMyStorePlan, useStoreSiteUrl } from "@/lib/myStorePlan";

export type PortalSection = {
  slug: string;
  label: string;
  icon: LucideIcon;
  group?: string;
  description?: string;
};

export function PortalLayout({
  title,
  base,
  sections,
}: {
  title: string;
  base: "/admin";
  sections: PortalSection[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  // Painel com cinzas neutros (ver .admin-neutral em styles.css). Fica no <html> para valer
  // também em janelas e menus flutuantes, e sai ao voltar para a loja.
  useEffect(() => {
    document.documentElement.classList.add("admin-neutral");
    return () => document.documentElement.classList.remove("admin-neutral");
  }, []);
  const adminProfile = useQuery({
    queryKey: ["admin", "portal-sidebar-profile", base],
    enabled: isSupabaseConfigured(),
    queryFn: async () => {
      const { data, error } = await getSupabase().auth.getUser();
      if (error) throw error;
      const user = data.user;
      if (!user) return { name: "", email: "", avatar: "" };
      const meta = user.user_metadata ?? {};
      const email = user.email ?? "";
      const name = String(
        meta["full_name"] || meta["name"] || meta["display_name"] || email.split("@")[0] || "",
      );
      return { name, email, avatar: String(meta["avatar_url"] || meta["picture"] || "") };
    },
    staleTime: 60_000,
    retry: false,
  });
  const myPlan = useMyStorePlan();
  const siteUrl = useStoreSiteUrl();
  const alert = planAlert(myPlan.data);
  // Sem a atualização do banco (null) o painel segue com a marca da Bewê, como antes.
  const isBewe = !myPlan.data || myPlan.data.store_id === BEWE_STORE_ID;
  const storeName = isBewe ? "Bewê Acessórios" : myPlan.data!.store_name;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    if (isSupabaseConfigured()) await getSupabase().auth.signOut();
    await navigate({ to: "/painel", replace: true });
  };
  const path = useRouterState({ select: (s) => s.location.pathname });
  const current = sections.find((s) => path.startsWith(`${base}/${s.slug}`));
  const groups = [...new Set(sections.map((s) => s.group ?? "Seções"))];
  // Menu: texto firme (600), ícone acompanhando a cor e item ativo na cor de destaque.
  const item =
    "group/item flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-[14px] font-semibold text-slate-700 transition-colors hover:bg-sidebar-accent hover:text-slate-900 [&>svg]:text-slate-500 hover:[&>svg]:text-slate-700";
  const active = {
    className:
      "!bg-sidebar-primary/10 !text-sidebar-primary [&>svg]:!text-sidebar-primary shadow-[inset_3px_0_0_var(--sidebar-primary)]",
  };
  const groupLabel =
    "hidden px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 md:block";

  return (
    <div className="flex min-h-screen flex-col bg-secondary md:flex-row">
      <aside
        className={`flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:shrink-0 md:overflow-y-auto transition-[width] ${collapsed ? "md:w-[72px]" : "md:w-64"}`}
      >
        <div className="flex h-24 items-center justify-between gap-2 border-b border-sidebar-border px-7">
          <Link
            to={base}
            className="flex min-w-0 items-center gap-3 px-1 py-2"
            aria-label={`${storeName} — início`}
            title={storeName}
          >
            {myPlan.isLoading ? (
              <span className="h-8 w-28 animate-pulse rounded-md bg-sidebar-accent" />
            ) : !isBewe ? (
              collapsed ? (
                <span className="grid size-10 place-items-center rounded-lg bg-[#0b1220] text-lg font-bold text-[#1fcf96]">
                  {storeName.trim().slice(0, 1).toUpperCase()}
                </span>
              ) : (
                <span className="line-clamp-2 text-lg font-bold leading-tight tracking-tight text-slate-900">
                  {storeName}
                </span>
              )
            ) : (
              <img
                src={collapsed ? "/bewe-monograma-oficial.png" : "/bewe-logo-oficial.png"}
                alt="Bewê Acessórios"
                width={collapsed ? 523 : 900}
                height={collapsed ? 400 : 522}
                className={
                  collapsed
                    ? "h-auto w-10 shrink-0 object-contain"
                    : "h-14 w-auto min-w-0 object-contain"
                }
                loading="eager"
              />
            )}
          </Link>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent md:block"
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        </div>
        {!collapsed && (
          <p className="px-6 pt-5 text-[11px] font-bold uppercase tracking-[0.14em] text-sidebar-primary">
            {title}
          </p>
        )}
        <nav className="flex flex-1 gap-1 overflow-x-auto p-3 md:flex-col md:gap-0.5">
          {!collapsed && <p className={`${groupLabel} pt-2`}>Principal</p>}
          <Link
            to={base}
            activeOptions={{ exact: true }}
            className={item}
            activeProps={active}
            title="Visão geral"
          >
            <LayoutDashboard className="size-[18px] shrink-0" />
            {!collapsed && "Visão geral"}
          </Link>
          {groups.map((g) => (
            <div key={g} className="contents md:block">
              {!collapsed && g !== "Principal" && <p className={`${groupLabel} pt-5`}>{g}</p>}
              {sections
                .filter((s) => (s.group ?? "Seções") === g)
                .map((s) => (
                  <Link
                    key={s.slug}
                    to={`${base}/$secao`}
                    params={{ secao: s.slug }}
                    className={item}
                    activeProps={active}
                    title={s.label}
                  >
                    <s.icon className="size-[18px] shrink-0" />
                    {!collapsed && s.label}
                  </Link>
                ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto border-t border-sidebar-border p-3">
          <ShopconectBadge collapsed={collapsed} />
          <Link
            to={`${base}/$secao`}
            params={{ secao: "conta" }}
            title="Minha conta: dados pessoais, e-mail e senha"
            className={`group flex min-w-0 items-center gap-3 rounded-md transition-colors hover:bg-sidebar-accent ${collapsed ? "justify-center p-1" : "px-2 py-2"}`}
            activeProps={{ className: "bg-sidebar-accent" }}
          >
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-sidebar-primary/15 text-sm font-bold text-sidebar-primary">
              {(() => {
                const avatar = adminProfile.data?.avatar;
                const name = adminProfile.data?.name;
                return avatar ? (
                  <img src={avatar} alt="" className="size-full object-cover" />
                ) : name ? (
                  name.trim().slice(0, 1).toUpperCase()
                ) : (
                  <UserRound className="size-4" />
                );
              })()}
            </span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/45">
                  Logado como
                </span>
                <>
                  <span
                    className="mt-0.5 block truncate text-sm font-semibold"
                    title={adminProfile.data?.name || "Administrador"}
                  >
                    {adminProfile.data?.name ||
                      (adminProfile.isLoading ? "Carregando conta…" : "Administrador")}
                  </span>
                  <span
                    className="block truncate text-xs text-sidebar-foreground/55"
                    title={adminProfile.data?.email || ""}
                  >
                    {adminProfile.data?.email || "Sessão administrativa"}
                  </span>
                </>
              </span>
            )}
            {!collapsed && (
              <ChevronRight className="size-4 shrink-0 text-sidebar-foreground/40 transition group-hover:translate-x-0.5 group-hover:text-sidebar-foreground/70" />
            )}
          </Link>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="border-b bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 md:px-10">
            <div>
              <nav
                aria-label="Trilha"
                className="flex items-center gap-1 text-xs text-muted-foreground"
              >
                <Link to={base} className="hover:text-foreground">
                  {title}
                </Link>
                <ChevronRight className="size-3" />
                <span className="text-foreground">{current?.label ?? "Visão geral"}</span>
              </nav>
              <h1 className="mt-1 text-[22px] font-bold tracking-tight">
                {current?.label ?? "Visão geral"}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {current?.description ??
                  "Acompanhe os principais indicadores da operação comercial."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={`${siteUrl}/`}
                target={siteUrl ? "_blank" : undefined}
                rel={siteUrl ? "noreferrer" : undefined}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-slate-700 shadow-xs hover:bg-secondary"
              >
                <Store className="size-4" /> Ver minha loja
              </a>
              <button
                onClick={() => void signOut()}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-graphite px-3 text-sm font-semibold text-graphite-foreground hover:bg-sidebar-primary"
              >
                <LogOut className="size-4" /> Sair da conta
              </button>
            </div>
          </div>
        </header>
        {alert && (
          <div
            role="status"
            className={`flex items-center gap-3 border-b px-6 py-3 text-sm font-medium md:px-10 ${
              alert.tone === "danger"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <AlertTriangle className="size-4 shrink-0" />
            <span>{alert.text}</span>
          </div>
        )}
        <div className="mx-auto max-w-[1440px] p-6 md:px-10 md:py-8">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

/** Selo discreto da plataforma no rodapé do menu do lojista. */
function ShopconectBadge({ collapsed }: { collapsed: boolean }) {
  return (
    <a
      href="https://www.shopconect.com.br"
      target="_blank"
      rel="noreferrer"
      title="Loja feita com Shopconect"
      className={`mb-2 flex items-center gap-2 rounded-md text-xs text-slate-500 transition-colors hover:bg-sidebar-accent hover:text-slate-700 ${collapsed ? "justify-center p-2" : "px-2 py-1.5"}`}
    >
      <img src="/shopconect-icone.svg" alt="" width={18} height={18} className="size-[18px]" />
      {!collapsed && (
        <span>
          Feito com{" "}
          <span className="font-bold text-slate-800">
            shop<span className="text-[#12b07d]">conect</span>
          </span>
        </span>
      )}
    </a>
  );
}
