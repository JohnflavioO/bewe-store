# PR 1 — Pagamento por loja (separa os dois fluxos)

**Fluxo 1, Central → Shopconect:** plano e implantação. Continua igual, com chave em `platform_secrets`. A única mudança é que não lê mais `PAGARME_SECRET_KEY` / `PAGARME_WEBHOOK_SECRET` do servidor.
**Fluxo 2, loja → conta do lojista:** cada loja recebe na própria conexão (`store_payment_connections`). Loja sem conexão ativa não finaliza a venda; não existe conta reserva.

## O que muda
- **Tabelas novas:**
  - `store_payment_connections` é versionada: active, replaced ou disconnected.
  - `store_payment_methods` guarda um provedor por forma de pagamento, e uma FK composta impede apontar para conexão de outra loja.
  - `store_payment_audit` registra as ações, sem credencial.
  - `orders.payment_connection_id` tem FK que confere loja e provedor.
- **Acesso às tabelas:** RLS ligado e sem política. Não há grant para anon/authenticated; só o servidor (service_role) lê. As funções `store_payment_*` também são só do servidor.
- **Credenciais:** AES-256-GCM com IV aleatório, versão da chave gravada e AAD `conexão|loja|provedor`. A credencial não abre se for copiada para outra linha.
- **Checkout:** a conta vem da loja dos produtos, e o pedido grava `provider` e `payment_connection_id`.
- **Webhook e confirmação da InfinitePay:**
  - Acha o pedido pela referência (`order_nsu`) e confere provedor, conexão e valor.
  - Consulta o `payment_check` com as credenciais da conexão gravada no pedido, mesmo que ela tenha sido trocada ou desconectada depois.
  - A loja informada no aviso não é usada.
- **Pagar.me das lojas:** desligado (503) até o PR 4. A cobrança da Central não é afetada.
- **Painel da loja → Meios de pagamento:** mostra situação, ambiente (Teste/Produção) e final mascarado. Tem o botão Desconectar, só para dono/admin, com registro de quem fez.
- **Central → Pagamentos:** novo botão "Migrar pagamento da Bewê", só para o super admin. É idempotente.

## Transição da Bewê (sai no PR 1b)
- Enquanto a Bewê não tem nenhuma conexão no banco, o checkout dela usa as variáveis antigas `INFINITEPAY_*`. Isso vale só para a Bewê.
- Depois da migração, ou de qualquer conexão criada, as variáveis antigas nunca mais são usadas.
- Para outras lojas, as variáveis nunca são usadas.

## Ordem de deploy (não pular etapas)
1. **Conferir a chave da Central** (item 7): no Supabase do Shopconect, abra Table Editor → `platform_secrets`.
   - Precisa existir a linha `pagarme_secret_key`. Não copie o valor: basta olhar se o começo é `sk_test_` (teste) ou `sk_` sem `test` (produção).
   - Precisa existir também a linha `pagarme_webhook_secret`.
   - Se faltar alguma, salve a chave em Central → Pagamentos → "Chave secreta da Stone" **antes** do merge. Depois do merge, a tela mostra "Ativo · teste" ou "Ativo · produção" lendo só essa tabela.
2. **Gerar a chave das credenciais** e cadastrar na Vercel como `PAYMENT_CREDENTIALS_KEY`, tipo Sensitive:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - Ambiente: **Production**.
   - Preview só recebe a chave se usar um banco Supabase diferente, e nesse caso com uma chave **diferente**.
   - Para conferir: Vercel → Settings → Environment Variables, compare `SUPABASE_URL` de Preview com o de Production. Se forem iguais, o preview usa o banco de produção e a chave de produção **não** vai para Preview.
3. **Aplicar a migration** `20261229120000_pagamento_por_loja.sql` no Supabase de produção. Ela só adiciona: o código atual continua funcionando com ela.
4. **Merge e deploy.** A Bewê continua vendendo pela transição, sem ficar fora do ar.
5. **Central → Pagamentos → "Migrar pagamento da Bewê".**
   - Esperado: "Migrado: $handle, chave …xxxx. N pedido(s) ligados".
   - Clicar de novo deve responder "já tem a conexão dela".
6. **Painel da Bewê → Meios de pagamento:** InfinitePay, Produção, Pix e Cartão.
7. **Compra real de R$ 1,00 na Bewê** com Pix, e confirmar que o pedido fica pago.
8. **Só então (PR 1b):** remover a transição do código e apagar `INFINITEPAY_API_KEY`, `INFINITEPAY_HANDLE`, `INFINITEPAY_ENABLED`, `CHECKOUT_PROVIDER`, `PAGARME_SECRET_KEY`, `PAGARME_WEBHOOK_USER`, `PAGARME_WEBHOOK_PASSWORD`, `PAYMENTS_ENABLED` e `PAGARME_WEBHOOK_SECRET` da Vercel.

## Testes
- **Banco (PGlite):**
  - Cliente, visitante e admin logados não leem conexões, formas nem histórico.
  - A forma de pagamento e o pedido não aceitam conexão de outra loja nem de outro provedor.
  - A migração liga os pedidos antigos da Bewê, não toca em outra loja e, rodada duas vezes, não duplica nem troca.
  - A troca de credencial cria uma conexão nova, move as formas e o pedido pendente fica com a conexão antiga.
  - Desconectar registra quem fez e não atinge outra loja.
- **Servidor:**
  - Criptografia: ida e volta, cópia para outra loja não abre e a rotação de chave funciona.
  - Fail-closed: uma segunda loja não usa a conta da Bewê.
  - Pedido antigo da Bewê confirma pela conexão migrada sem as variáveis antigas.
  - Troca ou desconexão não quebram pedido pendente.
  - A migração não envia nem devolve a credencial.
  - A Central ignora `PAGARME_SECRET_KEY`.

## Fora deste PR
- **Próximo item do mesmo tipo:** o frete do Melhor Envio ainda usa um token global (`src/server/shipping/melhorEnvio.ts`) e precisa virar uma conexão por loja.
- Conectar InfinitePay (PR 2), Mercado Pago (PR 3) e Stone/Pagar.me (PR 4) pela tela.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
