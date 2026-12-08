/**
 * Código de instalação do webchat (Tendidesk) colado no admin.
 *
 * O código é lido como HTML e só passa o que um webchat precisa: tags <script>
 * (externas só por HTTPS, ou código inline do carregador) e contêineres simples
 * (<div>/<span>) sem atributos de evento. Qualquer outra coisa é recusada ao salvar,
 * para que um texto colado por engano não vire HTML solto na loja.
 */

export type WebchatScript = {
  src: string | null;
  inline: string | null;
  attributes: [string, string][];
};
export type WebchatContainer = { tag: "div" | "span"; attributes: [string, string][] };
export type ParsedWebchat = {
  scripts: WebchatScript[];
  containers: WebchatContainer[];
  hosts: string[];
  errors: string[];
};

const SAFE_CONTAINER = new Set(["DIV", "SPAN"]);
const MARKER = "data-bewe-webchat";

function attributesOf(el: Element, errors: string[]) {
  const attrs: [string, string][] = [];
  for (const { name, value } of Array.from(el.attributes)) {
    if (/^on/i.test(name)) {
      errors.push(`Atributo de evento "${name}" não é permitido.`);
      continue;
    }
    if (name === "src") continue;
    attrs.push([name, value]);
  }
  return attrs;
}

export function parseWebchatEmbed(code: string, doc: Document = document): ParsedWebchat {
  const result: ParsedWebchat = { scripts: [], containers: [], hosts: [], errors: [] };
  const trimmed = code.trim();
  if (!trimmed) return result;
  const template = doc.createElement("template");
  template.innerHTML = trimmed;
  for (const node of Array.from(template.content.childNodes)) {
    if (node.nodeType === Node.COMMENT_NODE) continue;
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim())
        result.errors.push("Há texto solto fora das tags. Cole apenas o código do webchat.");
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    if (el.tagName === "SCRIPT") {
      const rawSrc = el.getAttribute("src");
      let src: string | null = null;
      if (rawSrc) {
        try {
          const url = new URL(rawSrc, "https://invalid.local");
          if (url.protocol !== "https:" || url.hostname === "invalid.local") throw new Error();
          src = url.href;
          if (!result.hosts.includes(url.hostname)) result.hosts.push(url.hostname);
        } catch {
          result.errors.push(`O script "${rawSrc}" precisa ser um endereço completo com https://.`);
          continue;
        }
      }
      const inline = el.textContent?.trim() ? el.textContent : null;
      if (!src && !inline) continue;
      result.scripts.push({ src, inline, attributes: attributesOf(el, result.errors) });
    } else if (el.tagName === "NOSCRIPT") {
      continue;
    } else if (SAFE_CONTAINER.has(el.tagName)) {
      if (el.children.length || el.textContent?.trim())
        result.errors.push(
          `A tag <${el.tagName.toLowerCase()}> deve vir vazia (só o contêiner do chat).`,
        );
      result.containers.push({
        tag: el.tagName.toLowerCase() as "div" | "span",
        attributes: attributesOf(el, result.errors),
      });
    } else {
      result.errors.push(
        `A tag <${el.tagName.toLowerCase()}> não é aceita. Cole apenas o código do webchat.`,
      );
    }
  }
  if (!result.scripts.length && !result.errors.length)
    result.errors.push("Nenhum <script> encontrado no código colado.");
  return result;
}

/** Instala o webchat uma única vez por carregamento da página. */
export function installWebchat(parsed: ParsedWebchat, doc: Document = document) {
  if (parsed.errors.length || !parsed.scripts.length) return false;
  if (doc.querySelector(`[${MARKER}]`)) return false;
  for (const container of parsed.containers) {
    const el = doc.createElement(container.tag);
    for (const [name, value] of container.attributes) el.setAttribute(name, value);
    el.setAttribute(MARKER, "container");
    doc.body.appendChild(el);
  }
  for (const script of parsed.scripts) {
    // Scripts criados via createElement executam; os inseridos por innerHTML não.
    const el = doc.createElement("script");
    for (const [name, value] of script.attributes) el.setAttribute(name, value);
    if (script.src) {
      el.src = script.src;
      if (!el.hasAttribute("defer")) el.async = true;
    }
    if (script.inline) el.text = script.inline;
    el.setAttribute(MARKER, "script");
    doc.body.appendChild(el);
  }
  return true;
}

/** Áreas onde o chat não aparece: o painel administrativo. */
export const isWebchatHiddenPath = (pathname: string) =>
  pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/admin-");
