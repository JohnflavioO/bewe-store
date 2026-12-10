/**
 * Medidas do banner principal da home (largura total da tela, sem margens).
 * A home exibe exatamente nessas proporções; o admin só aceita imagens nelas.
 */
export const BANNER_SIZES = {
  desktop: { width: 1920, height: 600, ratioLabel: "16:5", minWidth: 1440 },
  mobile: { width: 1080, height: 1350, ratioLabel: "4:5", minWidth: 810 },
} as const;

export type BannerKind = keyof typeof BANNER_SIZES;

/** Diferença de proporção aceita (2%), para arredondamentos de exportação. */
const RATIO_TOLERANCE = 0.02;

/** Confere a imagem enviada. Devolve a mensagem de erro, ou null se estiver dentro do padrão. */
export function checkBannerImage(kind: BannerKind, width: number, height: number): string | null {
  const size = BANNER_SIZES[kind];
  const expected = size.width / size.height;
  const ratio = width / height;
  const label = kind === "desktop" ? "computador" : "celular";
  if (Math.abs(ratio - expected) / expected > RATIO_TOLERANCE)
    return `A imagem de ${label} tem ${width} × ${height}px, fora da proporção ${size.ratioLabel}. Exporte em ${size.width} × ${size.height}px.`;
  if (width < size.minWidth)
    return `A imagem de ${label} tem ${width} × ${height}px e vai ficar borrada. Use ${size.width} × ${size.height}px (mínimo ${size.minWidth}px de largura).`;
  return null;
}
