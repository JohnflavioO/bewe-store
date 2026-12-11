import { describe, expect, it } from "vitest";
import { pageTitle, storeNameFrom } from "./storeIdentity";
import { fallbackTheme } from "./storeTheme";
import { BEWE_STORE_ID } from "@/lib/currentStore";
import { DEFAULT_THEME, NEUTRAL_THEME } from "@/lib/storeTheme";

describe("identidade da loja", () => {
  const matches = [{ loaderData: { store: { id: "x", name: "Teste Studio On", isBewe: false } } }];

  it("título da página leva o nome da loja do endereço", () => {
    expect(storeNameFrom(matches)).toBe("Teste Studio On");
    expect(pageTitle("Carrinho", matches)).toBe("Carrinho | Teste Studio On");
    expect(pageTitle("Carrinho", [])).toBe("Carrinho");
  });

  it("loja nova sem cores escolhidas nasce neutra; a Bewê mantém as dela", () => {
    expect(fallbackTheme(BEWE_STORE_ID)).toEqual(DEFAULT_THEME);
    expect(fallbackTheme("11111111-1111-4111-8111-111111111111")).toEqual(NEUTRAL_THEME);
  });
});
