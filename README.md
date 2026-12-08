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

## Produção

`npm run build` gera um servidor Node em `.output/`. Para iniciar:

```sh
npm start          # node .output/server/index.mjs (porta: variável PORT, padrão 3000)
```

Configuração pública fica no `.env` (veja `.env.example`); segredos nunca vão para o Git.
