import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME,
  THEME_PRESETS,
  contrast,
  mix,
  parseTheme,
  themeCss,
  themeProblems,
  themeVariables,
} from "./storeTheme";

describe("tema da loja", () => {
  it("todas as sugestões prontas passam na conferência de leitura", () => {
    for (const preset of THEME_PRESETS)
      expect(themeProblems(preset.theme), preset.name).toEqual([]);
  });

  it("com as cores padrão não gera CSS (vale o styles.css)", () => {
    expect(themeCss(DEFAULT_THEME)).toBe("");
  });

  it("gera CSS só para a vitrine, deixando o admin neutro de fora", () => {
    const css = themeCss(THEME_PRESETS[2]!.theme);
    expect(css.startsWith(":root:not(.admin-neutral){")).toBe(true);
    expect(css).toContain("--brand:#1e3a8a;");
    expect(css).toContain("--color-orange-600:#1e3a8a;");
  });

  it("deriva texto legível sobre os botões", () => {
    const vars = themeVariables({ ...DEFAULT_THEME, brand: "#1e3a8a" });
    expect(vars["--brand-foreground"]).toBe("#ffffff");
    expect(contrast(vars["--brand"]!, vars["--brand-foreground"]!)).toBeGreaterThan(4.5);
  });

  it("recusa combinações ilegíveis", () => {
    expect(themeProblems({ ...DEFAULT_THEME, ink: "#cccccc" }).length).toBeGreaterThan(0);
    expect(themeProblems({ ...DEFAULT_THEME, brand: "#ffe066" }).length).toBeGreaterThan(0);
    expect(themeProblems({ ...DEFAULT_THEME, brand: "azul" })).toEqual([
      "Cor de destaque: escolha uma cor válida.",
    ]);
  });

  it("valor gravado inválido volta ao padrão", () => {
    expect(parseTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ brand: "#ABCDEF", ink: 3 })).toEqual({
      ...DEFAULT_THEME,
      brand: "#abcdef",
    });
  });

  it("mistura cores", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});
