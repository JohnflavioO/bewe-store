import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AlertCircle, KeyRound, Loader2 } from "lucide-react";
import { PasswordField, PasswordMatchHint } from "@/components/auth/PasswordField";
import { AccountShell } from "@/components/auth/AccountShell";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { authService } from "@/services";
import { pageTitle } from "@/services/storeIdentity";

/**
 * Para onde leva o "Aceitar convite" do e-mail. O link já chega com a sessão de quem foi
 * convidado (o Supabase a coloca no endereço); aqui a pessoa cria a senha e vai para o painel.
 */
export const Route = createFileRoute("/criar-senha")({
  head: ({ matches }) => ({
    meta: [
      { title: pageTitle("Crie sua senha", matches) },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AcceptInvite,
});

type LinkState = "checking" | "ready" | "invalid";

function AcceptInvite() {
  const navigate = useNavigate();
  const [link, setLink] = useState<LinkState>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    const sb = getSupabase();
    let done = false;
    const settle = (ok: boolean) => {
      if (done) return;
      done = true;
      setLink(ok ? "ready" : "invalid");
    };
    // A sessão do link é lida do endereço logo ao abrir; pode chegar um instante depois.
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      if (session) settle(true);
    });
    void sb.auth.getSession().then(({ data }) => {
      if (data.session) settle(true);
    });
    const giveUp = window.setTimeout(() => settle(false), 4000);
    return () => {
      sub.subscription.unsubscribe();
      window.clearTimeout(giveUp);
    };
  }, []);

  const mutation = useMutation({
    mutationFn: () => {
      if (password !== confirm) throw new Error("As senhas não coincidem.");
      return authService.updatePassword(password);
    },
    onSuccess: async () => {
      await navigate({ to: "/admin", replace: true });
    },
    gcTime: 0,
  });

  return (
    <AccountShell>
      <main className="mx-auto max-w-lg px-4 py-12 sm:py-16">
        <section className="rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-9">
          <div className="mb-6 grid size-12 place-items-center rounded-xl bg-brand/10 text-brand">
            <KeyRound className="size-6" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">Convite aceito</p>
          <h1 className="mt-3 font-display text-3xl font-bold">Crie sua senha</h1>

          {link === "checking" && (
            <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Conferindo o convite…
            </p>
          )}

          {link === "invalid" && (
            <div className="mt-6 space-y-4 text-sm leading-6 text-muted-foreground">
              <p role="alert" className="flex items-start gap-2 text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                Este link de convite expirou ou já foi usado.
              </p>
              <p>
                Para entrar, peça um novo convite a quem administra a loja ou{" "}
                <Link to="/recuperar-senha" className="font-medium text-brand hover:underline">
                  crie a senha pelo "Esqueci a senha"
                </Link>{" "}
                com o mesmo e-mail.
              </p>
            </div>
          )}

          {link === "ready" && (
            <>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Escolha uma senha com pelo menos 8 caracteres. Depois de salvar, você entra direto
                no painel da loja.
              </p>
              <form
                className="mt-7 space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate();
                }}
              >
                <PasswordField
                  id="new-password"
                  label="Senha"
                  value={password}
                  onChange={setPassword}
                  onGenerated={setConfirm}
                  autoComplete="new-password"
                  minLength={8}
                  showGenerator
                />
                <div>
                  <PasswordField
                    id="confirm-password"
                    label="Confirmar senha"
                    value={confirm}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    minLength={8}
                    showGenerator={false}
                  />
                  <PasswordMatchHint password={password} confirmation={confirm} />
                </div>
                {mutation.isError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    {mutation.error.message}
                  </div>
                )}
                <Button type="submit" className="h-11 w-full" disabled={mutation.isPending}>
                  {mutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Salvando…
                    </>
                  ) : (
                    "Salvar senha e entrar"
                  )}
                </Button>
              </form>
            </>
          )}
        </section>
      </main>
    </AccountShell>
  );
}
