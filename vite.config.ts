// Configuração própria do Vite (sem Lovable).
// - tanstackStart: SSR + rotas; o servidor entra por src/server.ts (wrapper de erro).
// - nitro: só no build. Na Vercel gera o formato dela (.vercel/output); fora dela,
//   um servidor Node em .output/ (node .output/server/index.mjs).
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig(({ command }) => ({
  server: { host: "::", port: 8080 },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      server: { entry: "server" },
      // Código em **/server/** nunca pode ir para o navegador.
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
    }),
    // Na Vercel (VERCEL=1) o build sai no formato dela; fora, servidor Node em .output/.
    ...(command === "build"
      ? [nitro({ preset: process.env["VERCEL"] ? "vercel" : "node-server" })]
      : []),
    viteReact(),
  ],
}));
