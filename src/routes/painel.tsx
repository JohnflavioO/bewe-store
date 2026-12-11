import { createFileRoute, redirect } from "@tanstack/react-router";
import { StoreAdminLogin } from "@/components/portal/StoreAdminLogin";
import { currentHost } from "@/lib/currentStore";
import { PANEL_LOGIN_URL, panelMovesToPlatform } from "@/lib/platformHost";

/** Entrada única dos lojistas. No site de uma loja, leva para shopconect.com.br/painel. */
export const Route = createFileRoute("/painel")({
  loader: () => {
    if (panelMovesToPlatform(currentHost() ?? "")) throw redirect({ href: PANEL_LOGIN_URL });
  },
  head: () => ({
    meta: [
      { title: "Entrar na sua loja | Shopconect" },
      {
        name: "description",
        content: "Painel do lojista Shopconect: pedidos, produtos e a aparência da sua loja.",
      },
    ],
  }),
  component: StoreAdminLogin,
});
