import type { ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { SiteShell } from "@/components/shop/SiteShell";

/**
 * Moldura das telas de conta (esqueci a senha, nova senha, criar senha do convite).
 * No site de uma loja usa o cabeçalho da loja. No endereço da Shopconect (www) não há loja
 * nem carrinho, então o SiteShell quebraria a página: lá a tela usa o visual da plataforma,
 * o mesmo fundo escuro do login da Central, com a logo clara e o verde da marca.
 */
export function AccountShell({ children }: { children: ReactNode }) {
  const platform = useRouterState({
    select: (s) => (s.matches[0]?.loaderData as { platform?: boolean } | undefined)?.platform,
  });
  if (platform !== true) return <SiteShell>{children}</SiteShell>;
  return (
    <div className="platform-site platform-account relative flex min-h-screen flex-col overflow-hidden bg-[#0b1220] text-slate-900">
      {/* Brilho verde suave atrás do cartão. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-12rem] h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-[#1fcf96]/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:22px_22px]"
      />
      <header className="relative flex justify-center px-4 pt-12 sm:pt-16">
        <a href="/" aria-label="Shopconect, página inicial">
          <img
            src="/shopconect/logo-shopconect.png"
            alt="Shopconect"
            width={1058}
            height={236}
            className="h-9 w-auto sm:h-10"
          />
        </a>
      </header>
      <div className="relative flex-1 [&_main]:py-8 sm:[&_main]:py-10 [&_section]:border-0 [&_section]:shadow-2xl [&_section]:shadow-black/30">
        {children}
      </div>
      <footer className="relative flex items-center justify-center gap-2 px-4 pb-8 text-xs text-slate-400">
        <ShieldCheck className="size-3.5 text-[#1fcf96]" />
        Acesso seguro · Shopconect
      </footer>
    </div>
  );
}
