import { describe, expect, it } from "vitest";
import { validateCategoryName } from "./productCategories";

const existing = [{ id: "1", name: "Óculos de Sol", position: 1 }];

describe("validateCategoryName", () => {
  it("aceita nome novo e o mesmo nome ao editar a própria categoria", () => {
    expect(validateCategoryName("Armações", existing)).toBeNull();
    expect(validateCategoryName("óculos de sol", existing, "1")).toBeNull();
  });
  it("recusa vazio, longo demais e repetido (sem diferenciar maiúsculas)", () => {
    expect(validateCategoryName("   ", existing)).toMatch(/Informe/);
    expect(validateCategoryName("x".repeat(61), existing)).toMatch(/60/);
    expect(validateCategoryName("  ÓCULOS   de sol ", existing)).toMatch(/Já existe/);
  });
});
