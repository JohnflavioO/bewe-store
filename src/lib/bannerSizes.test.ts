import { describe, expect, it } from "vitest";
import { checkBannerImage } from "./bannerSizes";

describe("checkBannerImage", () => {
  it("aceita as medidas recomendadas e proporções iguais", () => {
    expect(checkBannerImage("desktop", 1920, 600)).toBeNull();
    expect(checkBannerImage("desktop", 2400, 750)).toBeNull();
    expect(checkBannerImage("mobile", 1080, 1350)).toBeNull();
  });
  it("recusa proporção diferente", () => {
    expect(checkBannerImage("desktop", 1920, 720)).toMatch(/fora da proporção 16:5/);
    expect(checkBannerImage("mobile", 1080, 1080)).toMatch(/fora da proporção 4:5/);
  });
  it("recusa imagem pequena demais", () => {
    expect(checkBannerImage("desktop", 960, 300)).toMatch(/borrada/);
  });
});
