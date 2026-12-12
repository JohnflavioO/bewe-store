import type { ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { SiteShell } from "@/components/shop/SiteShell";

/**
 * Moldura das telas de conta (esqueci a senha, nova senha, criar senha do convite).
 * No site de uma loja usa o cabeçalho da loja. No endereço da Shopconect (www) não há loja
 * nem carrinho, então o SiteShell quebraria a página: lá a tela aparece só com a marca.
 */
export function AccountShell({ children }: { children: ReactNode }) {
  const platform = useRouterState({
    select: (s) => (s.matches[0]?.loaderData as { platform?: boolean } | undefined)?.platform,
  });
  if (platform !== true) return <SiteShell>{children}</SiteShell>;
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex justify-center px-4 pt-10">
        <a href="/" aria-label="Shopconect">
          <img
            src="/shopconect/logo-shopconect-escuro.png"
            alt="Shopconect"
            className="h-10 w-auto"
          />
        </a>
      </header>
      {children}
    </div>
  );
}
