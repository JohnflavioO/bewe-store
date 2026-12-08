import { describe, expect, it } from "vitest";
import { isMissingAudienceColumn, orderBannersForViewer, type BannerAudience } from "./homeBanners";

const slide = (id: string, sort_order: number, audience?: BannerAudience) => ({
  id,
  sort_order,
  audience,
});

describe("orderBannersForViewer", () => {
  it("coloca os banners de revenda antes dos gerais, mantendo a ordem do admin em cada grupo", () => {
    const ordered = orderBannersForViewer([
      slide("geral-2", 2),
      slide("revenda-5", 5, "revendedor"),
      slide("geral-1", 1, "todos"),
      slide("revenda-0", 0, "revendedor"),
    ]);
    expect(ordered.map((s) => s.id)).toEqual(["revenda-0", "revenda-5", "geral-1", "geral-2"]);
  });

  it("trata banners sem público (antes da migração) como gerais", () => {
    expect(orderBannersForViewer([slide("b", 2), slide("a", 1)]).map((s) => s.id)).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("isMissingAudienceColumn", () => {
  it("reconhece a coluna ausente e ignora outros erros", () => {
    expect(
      isMissingAudienceColumn({
        code: "42703",
        message: "column homepage_hero_slides.audience does not exist",
      }),
    ).toBe(true);
    expect(
      isMissingAudienceColumn({
        code: "PGRST204",
        message: "Could not find the 'audience' column",
      }),
    ).toBe(true);
    expect(isMissingAudienceColumn({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingAudienceColumn(null)).toBe(false);
  });
});
