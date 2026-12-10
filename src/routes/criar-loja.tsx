import { createFileRoute, notFound } from "@tanstack/react-router";
import { CreateStore } from "@/components/platform/CreateStore";
import { onPlatformHost } from "@/lib/platformHost";

/** Cadastro de lojas: só no domínio da plataforma (shopconect.com.br). */
export const Route = createFileRoute("/criar-loja")({
  loader: () => {
    if (!onPlatformHost()) throw notFound();
  },
  head: () => ({
    meta: [
      { title: "Criar minha loja | Shopconect" },
      {
        name: "description",
        content: "Crie a sua loja online na Shopconect: escolha o plano e comece a vender.",
      },
    ],
  }),
  component: CreateStore,
});
