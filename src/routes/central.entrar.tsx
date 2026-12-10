import { createFileRoute } from "@tanstack/react-router";
import { CentralLogin } from "@/components/central/CentralLogin";

export const Route = createFileRoute("/central/entrar")({
  head: () => ({ meta: [{ title: "Entrar na Central | Shopconect" }] }),
  component: CentralLogin,
});
