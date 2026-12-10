import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { onPlatformHost } from "@/lib/platformHost";

/** A Central só existe no domínio da plataforma; no site das lojas, a página não existe. */
export const Route = createFileRoute("/central")({
  loader: () => {
    if (!onPlatformHost()) throw notFound();
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: Outlet,
});
