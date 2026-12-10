import type { ProductColor } from "@/services/catalog";

/** Cores sugeridas para óculos e acessórios; o lojista pode mudar nome e tom. */
export const COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: "Preto", hex: "#111111" },
  { name: "Tartaruga", hex: "#7a4a2a" },
  { name: "Marrom", hex: "#5a3a26" },
  { name: "Nude", hex: "#d8b9a0" },
  { name: "Transparente", hex: "#e9eef2" },
  { name: "Dourado", hex: "#c8a24a" },
  { name: "Prata", hex: "#b8bcc2" },
  { name: "Vermelho", hex: "#b91c1c" },
  { name: "Rosa", hex: "#e8a0b4" },
  { name: "Azul", hex: "#1e4e8c" },
  { name: "Verde", hex: "#2f6b4f" },
  { name: "Branco", hex: "#f8f8f8" },
];

/**
 * Foto ainda não enviada (escolhida no formulário antes de salvar). A cor guarda esta
 * referência e, ao salvar, ela vira o endereço da foto enviada (ver resolveColorImages).
 */
export const newImageRef = (file: File) => `nova:${file.name}:${file.size}:${file.lastModified}`;
export const isNewImageRef = (value: string) => value.startsWith("nova:");

/**
 * Troca as referências de fotos novas pelos endereços já enviados e solta as fotos que
 * saíram da galeria. `savedUrls` = fotos antigas na ordem do formulário + as novas enviadas.
 */
export function resolveColorImages(
  colors: ProductColor[],
  existingUrls: string[],
  newFiles: File[],
  savedUrls: string[],
): ProductColor[] {
  return colors.map((color) => {
    if (!color.image) return color;
    if (isNewImageRef(color.image)) {
      const index = newFiles.findIndex((file) => newImageRef(file) === color.image);
      return {
        ...color,
        image: index < 0 ? null : (savedUrls[existingUrls.length + index] ?? null),
      };
    }
    return savedUrls.includes(color.image) ? color : { ...color, image: null };
  });
}

/**
 * Confere a lista antes de salvar (o banco confere de novo). Devolve a lista limpa
 * ou lança um erro com a mensagem para o lojista.
 */
export function validateColors(enabled: boolean, colors: ProductColor[]): ProductColor[] {
  const clean = colors.map((c) => ({
    name: c.name.trim(),
    hex: c.hex.trim().toLowerCase(),
    available: c.available,
    image: c.image && (/^https:\/\//i.test(c.image) || isNewImageRef(c.image)) ? c.image : null,
  }));
  if (clean.length > 20) throw new Error("Cada produto pode ter no máximo 20 cores.");
  for (const c of clean) {
    if (!c.name)
      throw new Error("Dê um nome para cada cor (ex.: Preto, Tartaruga, Azul espelhado).");
    if (c.name.length > 40) throw new Error(`O nome da cor "${c.name}" passa de 40 letras.`);
    if (!/^#[0-9a-f]{6}$/.test(c.hex)) throw new Error(`Escolha o tom da cor "${c.name}".`);
  }
  const names = clean.map((c) => c.name.toLocaleLowerCase("pt-BR"));
  const repeated = names.find((n, i) => names.indexOf(n) !== i);
  if (repeated) throw new Error(`A cor "${repeated}" aparece duas vezes.`);
  if (enabled && clean.length === 0)
    throw new Error("Para ativar a escolha de cor, cadastre pelo menos uma cor.");
  if (enabled && !clean.some((c) => c.available))
    throw new Error("Deixe pelo menos uma cor disponível ou desative a escolha de cor.");
  return clean;
}
