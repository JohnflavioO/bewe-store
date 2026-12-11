import { describe, expect, it } from "vitest";
import { allowedOnPlatform, isPlatformHost, panelMovesToPlatform } from "./platformHost";

describe("domínio da plataforma", () => {
  it("reconhece shopconect com e sem www, porta e ponto final", () => {
    expect(isPlatformHost("shopconect.com.br")).toBe(true);
    expect(isPlatformHost("WWW.Shopconect.com.br.")).toBe(true);
    expect(isPlatformHost("shopconect.com.br:443")).toBe(true);
    expect(isPlatformHost("bewe.com.br")).toBe(false);
    expect(isPlatformHost("bewe-store.vercel.app")).toBe(false);
    expect(isPlatformHost("loja.shopconect.com.br")).toBe(false);
  });
  it("só landing, Central, cadastro e painel abrem na plataforma", () => {
    expect(allowedOnPlatform("/")).toBe(true);
    expect(allowedOnPlatform("/central")).toBe(true);
    expect(allowedOnPlatform("/criar-loja")).toBe(true);
    expect(allowedOnPlatform("/central/entrar")).toBe(true);
    expect(allowedOnPlatform("/catalogo")).toBe(false);
    expect(allowedOnPlatform("/adminx")).toBe(false);
    expect(allowedOnPlatform("/centralx")).toBe(false);
  });
});

describe("painel dos lojistas na Shopconect", () => {
  it("libera o painel e a entrada única no domínio da plataforma", () => {
    for (const path of ["/painel", "/admin-login", "/admin", "/admin/produtos"])
      expect(allowedOnPlatform(path)).toBe(true);
  });
  it("site de loja leva o painel para a Shopconect; teste e local seguem", () => {
    expect(panelMovesToPlatform("bewe.shopconect.com.br")).toBe(true);
    expect(panelMovesToPlatform("minhaloja.com.br")).toBe(true);
    expect(panelMovesToPlatform("www.shopconect.com.br")).toBe(false);
    expect(panelMovesToPlatform("bewe-store.vercel.app")).toBe(false);
    expect(panelMovesToPlatform("localhost:8080")).toBe(false);
    expect(panelMovesToPlatform("")).toBe(false);
  });
});
