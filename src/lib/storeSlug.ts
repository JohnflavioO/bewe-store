/** Nomes que não podem virar endereço de loja (mesma lista do banco, stores_slug_reserved). */
export const RESERVED_SLUGS = [
  "www",
  "app",
  "api",
  "admin",
  "central",
  "painel",
  "suporte",
  "ajuda",
  "blog",
  "mail",
  "email",
  "status",
  "static",
  "cdn",
  "assets",
  "loja",
  "lojas",
  "conta",
  "login",
  "cadastro",
];

/** "Loja da Ana & Cia" -> "loja-da-ana-cia" (minúsculas, sem acento, hífen entre palavras). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Mensagem de erro do endereço da loja, ou null se estiver válido. */
export function validateSlug(slug: string): string | null {
  if (slug.length < 3) return "Use pelo menos 3 letras ou números.";
  if (slug.length > 40) return "Use no máximo 40 caracteres.";
  if (!/^[a-z0-9](-?[a-z0-9])*$/.test(slug))
    return "Use só letras minúsculas, números e hífen (sem hífen no começo, no fim ou repetido).";
  if (RESERVED_SLUGS.includes(slug)) return "Esse nome é reservado. Escolha outro.";
  return null;
}
