import { createFileRoute } from "@tanstack/react-router";

/**
 * Aviso do Pagar.me para as LOJAS: desligado até o Pagar.me ter conexão por loja (PR 4).
 * Antes ele usava uma chave global do servidor (conta da Bewê), o que mandaria a venda de
 * qualquer loja para essa conta. Não confundir com a cobrança da Central
 * (/api/public/cobranca.$secret), que continua funcionando com a conta da Shopconect.
 */
export const Route = createFileRoute("/api/public/pagarme-webhook")({
  server: {
    handlers: {
      POST: () => new Response("Pagar.me das lojas ainda não está disponível", { status: 503 }),
    },
  },
});
