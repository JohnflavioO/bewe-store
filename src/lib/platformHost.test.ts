import { describe, expect, it } from "vitest";
import { allowedOnPlatform, isPlatformHost } from "./platformHost";

describe("domínio da plataforma", () => {
  it("reconhece shopconect com e sem www, porta e ponto final", () => {
    expect(isPlatformHost("shopconect.com.br")).toBe(true);
    expect(isPlatformHost("WWW.Shopconect.com.br.")).toBe(true);
    expect(isPlatformHost("shopconect.com.br:443")).toBe(true);
    expect(isPlatformHost("bewe.com.br")).toBe(false);
    expect(isPlatformHost("bewe-store.vercel.app")).toBe(false);
    expect(isPlatformHost("loja.shopconect.com.br")).toBe(false);
  });
  it("só a landing e a Central abrem na plataforma", () => {
    expect(allowedOnPlatform("/")).toBe(true);
    expect(allowedOnPlatform("/central")).toBe(true);
    expect(allowedOnPlatform("/criar-loja")).toBe(true);
    expect(allowedOnPlatform("/central/entrar")).toBe(true);
    expect(allowedOnPlatform("/catalogo")).toBe(false);
    expect(allowedOnPlatform("/admin")).toBe(false);
    expect(allowedOnPlatform("/centralx")).toBe(false);
  });
});
