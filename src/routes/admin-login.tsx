import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Loader2,
  LockKeyhole,
  Package,
  Palette,
  ShoppingBag,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { PasswordField } from "@/components/auth/PasswordField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authService } from "@/services";
import { currentHost, currentStoreId } from "@/lib/currentStore";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const Route = createFileRoute("/admin-login")({
  head: () => ({
    meta: [
      { title: "Entrar no painel da loja | Shopconect" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AdminLogin,
});

const HIGHLIGHTS: { icon: LucideIcon; text: string }[] = [
  { icon: BarChart3, text: "Vendas, pedidos e estoque em um só lugar" },
  { icon: Package, text: "Produtos, promoções e cupons em poucos cliques" },
  { icon: Palette, text: "A cara da sua loja do seu jeito" },
];

/** Nome da loja deste endereço, para o lojista saber em qual painel está entrando. */
function useStoreName() {
  return useQuery({
    queryKey: ["admin-login", "store-name"],
    enabled: isSupabaseConfigured(),
    queryFn: async () => {
      const id = await currentStoreId();
      const { data } = await getSupabase().from("stores").select("name").eq("id", id).single();
      return (data?.name as string | undefined) ?? null;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

function AdminLogin() {
  const navigate = useNavigate();
  const storeName = useStoreName();
  const host = typeof window === "undefined" ? (currentHost() ?? "") : window.location.host;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => authService.login(email, password, true),
    onSuccess: async () => {
      setPassword("");
      await navigate({ to: "/admin", replace: true });
    },
    onError: () => setPassword(""),
    gcTime: 0,
  });

  return (
    <main className="platform-site grid min-h-screen bg-white text-slate-900 antialiased lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Lado da marca: só em telas largas. */}
      <aside className="relative hidden overflow-hidden bg-[#0b1220] px-14 py-12 text-white lg:flex lg:flex-col">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-40 -top-40 size-[560px] rounded-full bg-[#1fcf96]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-48 -left-32 size-[520px] rounded-full bg-sky-500/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_75%)]"
        />

        <a
          href="https://www.shopconect.com.br"
          className="relative self-start"
          aria-label="Shopconect"
        >
          <img
            src="/shopconect/logo-shopconect.png"
            alt="Shopconect"
            width={1058}
            height={236}
            className="h-12 w-auto drop-shadow-[0_6px_24px_rgba(31,207,150,0.25)]"
          />
        </a>

        <PanelPreview />

        <div className="relative">
          <h2 className="max-w-md text-[34px] font-bold leading-tight tracking-tight">
            O painel da sua loja, <span className="text-[#1fcf96]">pronto para vender.</span>
          </h2>
          <ul className="mt-7 grid gap-3">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-[15px] text-slate-300">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-[#1fcf96] ring-1 ring-white/10">
                  <Icon className="size-[18px]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
          <p className="mt-10 text-xs text-slate-500">
            © {new Date().getFullYear()} Shopconect · Plataforma de lojas virtuais
          </p>
        </div>
      </aside>

      {/* Formulário. */}
      <section className="flex flex-col bg-slate-50/60">
        {/* Topo no celular: o logo pede fundo escuro (o "shop" é branco). */}
        <div className="flex items-center justify-between bg-[#0b1220] px-6 py-5 lg:hidden">
          <a href="https://www.shopconect.com.br" aria-label="Shopconect">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1058}
              height={236}
              className="h-8 w-auto"
            />
          </a>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-300 hover:text-white"
          >
            <ArrowLeft className="size-4" /> Ver a loja
          </Link>
        </div>
        <div className="hidden justify-end px-12 pt-8 lg:flex">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-xs transition hover:text-slate-900"
          >
            <ArrowLeft className="size-4" /> Ver a loja
          </Link>
        </div>

        <div className="mx-auto my-auto w-full max-w-[420px] px-6 py-10 sm:px-0">
          <div className="rounded-2xl border bg-white p-7 shadow-[0_20px_60px_-30px_rgba(11,18,32,0.35)] sm:p-9">
            <div className="mb-8 inline-flex max-w-full items-center gap-3 rounded-xl border bg-slate-50 px-3 py-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-slate-600 shadow-sm">
                <Store className="size-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {storeName.data ?? (storeName.isLoading ? "Carregando loja…" : "Sua loja")}
                </span>
                <span className="block truncate text-xs text-slate-500">{host}</span>
              </span>
            </div>

            <h1 className="text-3xl font-bold tracking-tight">Entrar no painel</h1>
            <p className="mt-2 text-slate-500">Use o e-mail e a senha da equipe da loja.</p>

            <form
              className="mt-8 space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                mutation.mutate();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="admin-email">E-mail</Label>
                <Input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  required
                  disabled={mutation.isPending}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-11 bg-white focus-visible:ring-[#1fcf96]/40"
                  placeholder="voce@sualoja.com.br"
                />
              </div>
              <div className="space-y-2">
                <PasswordField
                  id="admin-password"
                  label="Senha"
                  autoComplete="current-password"
                  required
                  disabled={mutation.isPending}
                  value={password}
                  onChange={setPassword}
                  className="bg-white focus-visible:ring-[#1fcf96]/40"
                  placeholder="Sua senha"
                  showGenerator={false}
                  showStrength={false}
                />
              </div>
              <div className="-mt-2 text-right">
                <Link
                  to="/recuperar-senha"
                  className="text-sm font-medium text-emerald-700 underline-offset-4 hover:underline"
                >
                  Esqueci minha senha
                </Link>
              </div>
              {mutation.isError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  {mutation.error.message}
                </div>
              )}
              <Button
                type="submit"
                className="h-11 w-full bg-[#0b1220] font-semibold text-white hover:bg-[#16233b]"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Entrando…
                  </>
                ) : (
                  <>
                    <LockKeyhole className="size-4" /> Entrar
                  </>
                )}
              </Button>
            </form>

            <p className="mt-8 text-center text-sm text-slate-500">
              Ainda não tem loja?{" "}
              <a
                href="https://www.shopconect.com.br/criar-loja"
                className="font-semibold text-emerald-700 hover:underline"
              >
                Crie a sua na Shopconect
              </a>
            </p>
          </div>
        </div>

        <p className="flex items-center justify-center gap-1.5 pb-6 text-xs text-slate-400">
          <LockKeyhole className="size-3" /> Acesso protegido · só a equipe da loja entra aqui
        </p>
      </section>
    </main>
  );
}

/** Ilustração do painel (dados de exemplo) no lado da marca. */
function PanelPreview() {
  const bars = [38, 52, 44, 68, 58, 82, 74];
  return (
    <div aria-hidden="true" className="relative my-auto py-12">
      <div className="relative mx-auto max-w-[400px]">
        <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl backdrop-blur">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
              Vendas da semana
            </p>
            <span className="rounded-full bg-[#1fcf96]/15 px-2 py-0.5 text-[11px] font-semibold text-[#1fcf96]">
              +24%
            </span>
          </div>
          <p className="mt-2 text-3xl font-bold tracking-tight">R$ 8.420</p>
          <div className="mt-5 flex h-24 items-end gap-2">
            {bars.map((h, i) => (
              <span
                key={i}
                className={`flex-1 rounded-t-md ${i === bars.length - 2 ? "bg-[#1fcf96]" : "bg-white/15"}`}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-slate-500">
            {["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => (
              <span key={i} className="flex-1 text-center">
                {d}
              </span>
            ))}
          </div>
        </div>

        <div className="absolute -left-8 -top-14 flex items-center gap-3 rounded-xl border border-white/10 bg-[#111a2e]/95 px-4 py-3 shadow-xl">
          <span className="grid size-8 place-items-center rounded-lg bg-[#1fcf96] text-[#0b1220]">
            <ShoppingBag className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold">Novo pedido #1043</p>
            <p className="text-[11px] text-slate-400">Pix aprovado · R$ 189,90</p>
          </div>
        </div>

        <div className="absolute -bottom-8 -right-8 flex items-center gap-3 rounded-xl border border-white/10 bg-[#111a2e]/95 px-4 py-3 shadow-xl">
          <span className="grid size-8 place-items-center rounded-lg bg-white/10 text-[#1fcf96]">
            <Truck className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold">12 pedidos enviados</p>
            <p className="text-[11px] text-slate-400">frete calculado na hora</p>
          </div>
        </div>
      </div>
    </div>
  );
}
