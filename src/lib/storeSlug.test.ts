import { describe, expect, it } from "vitest";
import { slugify, validateSlug } from "./storeSlug";

describe("endereço da loja", () => {
  it("gera a partir do nome", () => {
    expect(slugify("Loja da Ana & Cia")).toBe("loja-da-ana-cia");
    expect(slugify("  Óculos Ção!! ")).toBe("oculos-cao");
    expect(slugify("a".repeat(50))).toHaveLength(40);
  });
  it("valida formato e nomes reservados", () => {
    expect(validateSlug("bewe")).toBeNull();
    expect(validateSlug("ab")).toMatch(/3/);
    expect(validateSlug("-loja")).toMatch(/hífen/);
    expect(validateSlug("loja--ana")).toMatch(/hífen/);
    expect(validateSlug("Loja")).toMatch(/minúsculas/);
    expect(validateSlug("admin")).toMatch(/reservado/);
  });
});
