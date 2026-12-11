import { createFileRoute, redirect } from "@tanstack/react-router";
import { PortalLayout } from "@/components/portal/PortalLayout";
import { portals } from "@/components/portal/portals";
import { AdminGate } from "@/components/portal/AdminGate";
import { currentHost } from "@/lib/currentStore";
import { PLATFORM_ORIGIN, panelMovesToPlatform } from "@/lib/platformHost";

/** Painel da loja. Funciona na Shopconect; no site de uma loja, leva para lá. */
export const Route = createFileRoute("/admin")({
  loader: ({ location }) => {
    if (panelMovesToPlatform(currentHost() ?? ""))
      throw redirect({ href: `${PLATFORM_ORIGIN}${location.pathname}` });
  },
  head: () => ({
    meta: [
      { title: "Painel da loja | Shopconect" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: () => (
    <AdminGate>
      <PortalLayout title={portals.admin.title} base="/admin" sections={portals.admin.sections} />
    </AdminGate>
  ),
});
