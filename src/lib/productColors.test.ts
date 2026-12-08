import { describe, expect, it } from "vitest";
import { validateColors } from "./productColors";

const cor = (name: string, hex = "#111111", available = true) => ({
  name,
  hex,
  available,
  image: null,
});

describe("validateColors", () => {
  it("limpa espaços e aceita uma lista válida", () => {
    expect(validateColors(true, [cor(" Preto "), cor("Tartaruga", "#7A4A2A")])).toEqual([
      cor("Preto"),
      cor("Tartaruga", "#7a4a2a"),
    ]);
  });
  it("recusa nome vazio, tom inválido e nome repetido", () => {
    expect(() => validateColors(false, [cor("")])).toThrow(/nome/);
    expect(() => validateColors(false, [cor("Azul", "azul")])).toThrow(/tom/);
    expect(() => validateColors(false, [cor("Preto"), cor("preto")])).toThrow(/duas vezes/);
  });
  it("exige ao menos uma cor disponível quando a escolha está ligada", () => {
    expect(() => validateColors(true, [])).toThrow(/pelo menos uma cor/);
    expect(() => validateColors(true, [cor("Preto", "#111111", false)])).toThrow(/disponível/);
    expect(validateColors(false, [])).toEqual([]);
  });
  it("descarta imagem que não seja https", () => {
    expect(validateColors(false, [{ ...cor("Preto"), image: "http://x" }])[0]?.image).toBeNull();
  });
});
