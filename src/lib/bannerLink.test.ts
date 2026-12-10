import { describe, expect, it } from "vitest";
import { splitInternalUrl, targetProblem, targetToUrl, urlToTarget } from "./bannerLink";

describe("destino do banner", () => {
  it("converte categoria, produto e catálogo nos dois sentidos", () => {
    for (const target of [
      { kind: "catalog" } as const,
      { kind: "category", category: "Óculos de Sol" } as const,
      { kind: "product", productId: "0b6c1a52-1d0e-4c8e-9e0f-4b1f2a3c4d5e" } as const,
    ])
      expect(urlToTarget(targetToUrl(target))).toEqual(target);
  });
  it("mantém categoria e produto ainda não escolhidos", () => {
    expect(urlToTarget(targetToUrl({ kind: "category", category: "" }))).toEqual({
      kind: "category",
      category: "",
    });
    expect(urlToTarget(targetToUrl({ kind: "product", productId: "" }))).toEqual({
      kind: "product",
      productId: "",
    });
  });
  it("outros links ficam como link livre", () => {
    expect(urlToTarget("https://instagram.com/bewe")).toEqual({
      kind: "custom",
      url: "https://instagram.com/bewe",
    });
    expect(urlToTarget("/catalogo?categoria=A&q=b")).toEqual({
      kind: "custom",
      url: "/catalogo?categoria=A&q=b",
    });
  });
  it("separa caminho e filtro dos links internos", () => {
    expect(splitInternalUrl("/catalogo?categoria=%C3%93culos%20de%20Sol")).toEqual({
      to: "/catalogo",
      search: { categoria: "Óculos de Sol" },
    });
    expect(splitInternalUrl("https://x.com")).toBeNull();
    expect(splitInternalUrl("//x.com")).toBeNull();
  });
  it("exige escolha e link válido", () => {
    expect(targetProblem({ kind: "category", category: "" })).toMatch(/categoria/);
    expect(targetProblem({ kind: "product", productId: "" })).toMatch(/produto/);
    expect(targetProblem({ kind: "custom", url: "www.site.com" })).toMatch(/https/);
    expect(targetProblem({ kind: "custom", url: "/sobre" })).toBeNull();
  });
});
