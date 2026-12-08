# Bewe Store

Loja virtual da Bewe Acessórios. Repositório independente, sem ligação com o Lovable.

## Rodar localmente

Requer Node.js 22+ e npm.

```sh
npm ci
npm run dev        # http://localhost:8080
```

## Verificações (antes de abrir PR)

```sh
npm run check     # lint, typecheck, testes e build (o mesmo que o CI roda)
```

## Banco de dados (Supabase)

O schema inteiro está em uma migration só: `supabase/migrations/20261208120000_bewe_baseline.sql`.
Ela é aplicada uma vez, num projeto Supabase novo e vazio. Mudanças futuras entram como
migrations novas na mesma pasta.

`supabase/tests/baseline.test.ts` aplica as migrations num Postgres em memória (PGlite) e testa
cadastro de produto, pedido, pagamento, pontos e as regras de acesso (RLS). Roda junto com
`npm run check`, sem tocar em banco real.

## Produção

`npm run build` gera um servidor Node em `.output/`. Para iniciar:

```sh
npm start          # node .output/server/index.mjs (porta: variável PORT, padrão 3000)
```

Configuração pública fica no `.env` (veja `.env.example`); segredos nunca vão para o Git.
