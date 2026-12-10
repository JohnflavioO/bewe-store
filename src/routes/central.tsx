import { createFileRoute } from "@tanstack/react-router";
import { CentralPage } from "@/components/central/CentralPage";

export const Route = createFileRoute("/central")({
  head: () => ({
    meta: [
      { title: "Central de lojas | Plataforma" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CentralPage,
});
