import { describe, expect, it } from "vitest";
import { documentKind, formatDocument } from "./document";

describe("CPF e CNPJ", () => {
  it("reconhece documentos válidos e recusa os inválidos", () => {
    expect(documentKind("529.982.247-25")).toBe("CPF");
    expect(documentKind("529.982.247-24")).toBeNull();
    expect(documentKind("111.111.111-11")).toBeNull();
    expect(documentKind("11.222.333/0001-81")).toBe("CNPJ");
    expect(documentKind("11.222.333/0001-80")).toBeNull();
    expect(documentKind("123")).toBeNull();
  });

  it("formata enquanto digita", () => {
    expect(formatDocument("52998224725")).toBe("529.982.247-25");
    expect(formatDocument("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatDocument("5299")).toBe("529.9");
  });
});
