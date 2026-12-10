import { describe, expect, it } from "vitest";
import { categoriesOf, filterCatalog, type CatalogProduct } from "./catalog";

const product = (over: Partial<CatalogProduct>): CatalogProduct => ({
  slug: "p-1",
  name: "Óculos X",
  brand: null,
  sku: "OX-1",
  category: "Óculos",
  description: null,
  specs: [],
  images: [],
  inStock: null,
  stock: null,
  customerPrice: 129.9,
  currency: "BRL",
  colorsEnabled: false,
  colors: [],
  ...over,
});

describe("catalog filters", () => {
  it("filters by text, SKU, category and keeps unknown availability", () => {
    const list = [
      product({}),
      product({ slug: "p-2", name: "Colar", sku: "C-2", category: "Colares" }),
    ];
    expect(filterCatalog(list, { q: "ox-1" }).map((p) => p.slug)).toEqual(["p-1"]);
    expect(filterCatalog(list, { categoria: "Colares" }).map((p) => p.slug)).toEqual(["p-2"]);
    expect(filterCatalog(list, { disponivel: true })).toHaveLength(2);
    expect(categoriesOf(list)).toEqual(["Colares", "Óculos"]);
    expect(categoriesOf(list, ["óculos"])).toEqual(["Óculos", "Colares"]);
  });
  it("hides only products known to be out of stock", () => {
    const list = [product({ inStock: false }), product({ slug: "p-2", inStock: true })];
    expect(filterCatalog(list, { disponivel: true }).map((p) => p.slug)).toEqual(["p-2"]);
  });
});
