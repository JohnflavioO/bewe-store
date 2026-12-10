import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { isPlatformAdmin } from "@/lib/currentStore";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { PasswordField } from "@/components/auth/PasswordField";
import { AlertCircle, ArrowLeft, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authService } from "@/services";

export const Route = createFileRoute("/admin-login")({
  head: () => ({
    meta: [
      { title: "Acesso administrativo | Bewê" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AdminLogin,
});

function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => authService.login(email, password, true),
    onSuccess: async () => {
      setPassword("");
      // Super admin vai para a Central de lojas; lojista, para o painel da loja dele.
      await navigate({ to: (await isPlatformAdmin()) ? "/central" : "/admin", replace: true });
    },
    onError: () => setPassword(""),
    gcTime: 0,
  });

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-sand px-4 py-10 text-graphite">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(255,255,255,0.6),transparent_45%)]"
      />
      <div className="relative w-full max-w-md">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-graphite/70 transition hover:text-graphite"
        >
          <ArrowLeft className="size-4" /> Voltar para a loja pública
        </Link>
        <section className="rounded-2xl border border-graphite/10 bg-white p-7 shadow-xl sm:p-9">
          <div className="mb-8 flex items-center gap-3">
            <img src="/bewe-icone-192.png" alt="" className="size-11 rounded-lg" />
            <div>
              <p className="font-display text-lg font-bold">
                Bewê <span className="text-brand">Acessórios</span>
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Central administrativa
              </p>
            </div>
          </div>
          <div className="mb-6 grid size-12 place-items-center rounded-xl border border-brand/25 bg-brand/10 text-brand">
            <ShieldCheck className="size-6" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Acesso Super Admin</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Área restrita à equipe administrativa da Bewê. Entre com suas credenciais autorizadas.
          </p>
          <form
            className="mt-8 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              mutation.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="admin-email" className="text-muted-foreground">
                E-mail administrativo
              </Label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="username"
                required
                disabled={mutation.isPending}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-11 border-input bg-white text-graphite placeholder:text-muted-foreground focus-visible:ring-brand/40"
                placeholder="admin@empresa.com.br"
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
                className="border-input bg-white text-graphite focus-visible:ring-brand/40"
                placeholder="Sua senha"
                showGenerator={false}
                showStrength={false}
              />
            </div>
            <div className="-mt-2 text-right">
              <Link
                to="/recuperar-senha"
                className="text-sm font-medium text-brand-strong underline-offset-4 hover:underline"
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
              className="h-11 w-full bg-graphite font-semibold text-white hover:bg-brand-strong"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Verificando acesso…
                </>
              ) : (
                <>
                  <LockKeyhole className="size-4" /> Entrar na central administrativa
                </>
              )}
            </Button>
          </form>
          <div className="mt-6 flex items-start gap-2 border-t border-graphite/10 pt-5 text-xs leading-5 text-muted-foreground">
            <LockKeyhole className="mt-0.5 size-3.5 shrink-0" /> Acesso validado pelo sistema de
            autenticação e pela função de autorização administrativa.
          </div>
        </section>
        <p className="mt-5 text-center text-xs text-graphite/50">
          Ambiente administrativo separado da navegação pública.
        </p>
      </div>
    </main>
  );
}
