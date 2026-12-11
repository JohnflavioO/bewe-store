import { createFileRoute, redirect } from "@tanstack/react-router";
import { currentHost } from "@/lib/currentStore";
import { PANEL_LOGIN_URL, panelMovesToPlatform } from "@/lib/platformHost";

/** Endereço antigo do login do painel: agora a entrada é /painel (na Shopconect). */
export const Route = createFileRoute("/admin-login")({
  loader: () => {
    if (panelMovesToPlatform(currentHost() ?? "")) throw redirect({ href: PANEL_LOGIN_URL });
    throw redirect({ to: "/painel", replace: true });
  },
});
