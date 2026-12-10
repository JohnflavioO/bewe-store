/**
 * Destino do banner: catálogo, uma categoria, um produto ou um link livre.
 * No banco fica só a URL (homepage_hero_slides.button_url); aqui se converte nos dois sentidos.
 */
export type BannerTarget =
  | { kind: "catalog" }
  | { kind: "category"; category: string }
  | { kind: "product"; productId: string }
  | { kind: "custom"; url: string };

export function targetToUrl(target: BannerTarget): string {
  switch (target.kind) {
    case "catalog":
      return "/catalogo";
    case "category":
      return `/catalogo?categoria=${encodeURIComponent(target.category)}`;
    case "product":
      return `/produto/${encodeURIComponent(target.productId)}`;
    case "custom":
      return target.url.trim();
  }
}

export function urlToTarget(url: string): BannerTarget {
  const value = (url ?? "").trim();
  if (!value || value === "/catalogo") return { kind: "catalog" };
  const internal = splitInternalUrl(value);
  if (internal) {
    const keys = Object.keys(internal.search);
    // Categoria ou produto ainda não escolhidos também contam (valor vazio), para o seletor manter a opção.
    if (internal.to === "/catalogo" && keys.length === 1 && "categoria" in internal.search)
      return { kind: "category", category: internal.search["categoria"] ?? "" };
    const product = /^\/produto\/([^/]*)$/.exec(internal.to);
    if (product && keys.length === 0)
      return { kind: "product", productId: decodeURIComponent(product[1]!) };
  }
  return { kind: "custom", url: value };
}

/** Separa caminho e parâmetros de um link interno ("/catalogo?categoria=X"). Externo → null. */
export function splitInternalUrl(
  url: string,
): { to: string; search: Record<string, string> } | null {
  if (!url.startsWith("/") || url.startsWith("//")) return null;
  const parsed = new URL(url, "https://loja.local");
  return { to: parsed.pathname, search: Object.fromEntries(parsed.searchParams) };
}

/** Problema do destino escolhido, ou null se pode salvar. */
export function targetProblem(target: BannerTarget): string | null {
  if (target.kind === "category" && !target.category.trim())
    return "Escolha a categoria do banner.";
  if (target.kind === "product" && !target.productId) return "Escolha o produto do banner.";
  if (target.kind === "custom") {
    const url = target.url.trim();
    if (!(url.startsWith("/") || url.startsWith("https://")) || url.startsWith("//"))
      return "O link deve começar com / (página da loja) ou https://.";
  }
  return null;
}
