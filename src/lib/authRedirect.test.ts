import { describe, expect, it } from "vitest";
import { isAuthRedirectHost } from "./authRedirect";

describe("isAuthRedirectHost", () => {
  it("aceita endereços da plataforma, da Vercel e locais", () => {
    for (const host of [
      "www.shopconect.com.br",
      "bewe.shopconect.com.br",
      "bewe-store.vercel.app",
      "localhost:8080",
    ])
      expect(isAuthRedirectHost(host)).toBe(true);
  });
  it("domínio próprio de loja volta pelo endereço automático", () => {
    expect(isAuthRedirectHost("minhaloja.com.br")).toBe(false);
    expect(isAuthRedirectHost("shopconect.com.br.golpe.com")).toBe(false);
  });
});
