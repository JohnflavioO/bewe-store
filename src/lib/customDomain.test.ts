import { describe, expect, it } from "vitest";
import { dnsRecords, domainHostnames, isApexDomain, normalizeDomain } from "./customDomain";

describe("normalizeDomain", () => {
  it("limpa protocolo, caminho, www e maiúsculas", () => {
    expect(normalizeDomain(" https://WWW.MinhaLoja.com.br/produtos?x=1 ")).toEqual({
      ok: true,
      hostname: "minhaloja.com.br",
    });
    expect(normalizeDomain("loja.meusite.com")).toEqual({ ok: true, hostname: "loja.meusite.com" });
  });

  it("recusa endereços inválidos, da plataforma ou só a terminação", () => {
    for (const bad of ["", "minha loja.com.br", "lojá.com.br", "semponto", "com.br", "1.2.3.4"])
      expect(normalizeDomain(bad).ok).toBe(false);
    for (const platform of ["shopconect.com.br", "bewe.shopconect.com.br", "x.vercel.app"])
      expect(normalizeDomain(platform).ok).toBe(false);
  });
});

describe("domínio principal e subdomínio", () => {
  it("separa domínio principal de subdomínio", () => {
    expect(isApexDomain("minhaloja.com.br")).toBe(true);
    expect(isApexDomain("minhaloja.com")).toBe(true);
    expect(isApexDomain("loja.minhaloja.com.br")).toBe(false);
    expect(isApexDomain("com.br")).toBeNull();
  });

  it("domínio principal recebe também o www", () => {
    expect(domainHostnames("minhaloja.com.br")).toEqual([
      "minhaloja.com.br",
      "www.minhaloja.com.br",
    ]);
    expect(domainHostnames("loja.meusite.com")).toEqual(["loja.meusite.com"]);
  });

  it("monta os registros de DNS", () => {
    expect(dnsRecords("minhaloja.com.br")).toEqual([
      { type: "A", name: "@", value: "76.76.21.21" },
      { type: "CNAME", name: "www", value: "cname.vercel-dns.com" },
    ]);
    expect(dnsRecords("loja.meusite.com.br")).toEqual([
      { type: "CNAME", name: "loja", value: "cname.vercel-dns.com" },
    ]);
  });
});
