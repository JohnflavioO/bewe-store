/**
 * Contato da loja: redes sociais (ícones no rodapé) e WhatsApp (balão de atendimento).
 * Fica em storefront_contact (uma linha, id = 1), editado no painel em "Redes e WhatsApp".
 */
export const SOCIAL_NETWORKS = [
  {
    key: "instagram",
    label: "Instagram",
    base: "https://instagram.com/",
    hosts: ["instagram.com"],
  },
  {
    key: "facebook",
    label: "Facebook",
    base: "https://facebook.com/",
    hosts: ["facebook.com", "fb.com"],
  },
  { key: "tiktok", label: "TikTok", base: "https://tiktok.com/@", hosts: ["tiktok.com"] },
  {
    key: "youtube",
    label: "YouTube",
    base: "https://youtube.com/@",
    hosts: ["youtube.com", "youtu.be"],
  },
  {
    key: "pinterest",
    label: "Pinterest",
    base: "https://pinterest.com/",
    hosts: ["pinterest.com", "pin.it"],
  },
] as const;
export type SocialKey = (typeof SOCIAL_NETWORKS)[number]["key"];
export type BubblePosition = "right" | "left";

export type StoreContact = {
  /** Só dígitos, com DDI (ex.: 5511987654321). Vazio: sem balão. */
  whatsapp: string;
  /** Mensagem que já vem escrita quando o cliente abre a conversa. */
  whatsappMessage: string;
  whatsappPosition: BubblePosition;
  /** Endereços completos (https://…). Ausente: rede não aparece. */
  social: Partial<Record<SocialKey, string>>;
};

export const EMPTY_CONTACT: StoreContact = {
  whatsapp: "",
  whatsappMessage: "",
  whatsappPosition: "right",
  social: {},
};
export const MESSAGE_MAX = 300;

/**
 * Número como o lojista digitou ("(11) 98765-4321", "+55 11 98765-4321") → só dígitos com DDI.
 * Número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55.
 */
export function normalizeWhatsapp(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function whatsappProblem(digits: string): string | null {
  if (!digits) return null;
  if (digits.length < 12 || digits.length > 13)
    return "WhatsApp: informe DDD e número, por exemplo (11) 98765-4321.";
  return null;
}

/** "5511987654321" → "+55 (11) 98765-4321" (outros países ficam só com os dígitos). */
export function formatWhatsapp(digits: string): string {
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digits);
  return br ? `+55 (${br[1]}) ${br[2]}-${br[3]}` : digits ? `+${digits}` : "";
}

export function whatsappUrl(contact: Pick<StoreContact, "whatsapp" | "whatsappMessage">): string {
  const text = contact.whatsappMessage.trim();
  return `https://wa.me/${contact.whatsapp}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/**
 * Perfil como o lojista digitou ("@bewe", "bewe", "instagram.com/bewe", "https://…") → endereço https.
 * Vazio continua vazio.
 */
export function normalizeSocial(key: SocialKey, input: string): string {
  const value = input.trim();
  if (!value) return "";
  const network = SOCIAL_NETWORKS.find((n) => n.key === key)!;
  if (/^https?:\/\//i.test(value)) return value.replace(/^http:\/\//i, "https://");
  if (
    network.hosts.some((h) =>
      value
        .toLowerCase()
        .replace(/^www\./, "")
        .startsWith(h),
    )
  )
    return `https://${value.replace(/^www\./i, "")}`;
  const handle = value.replace(/^@/, "");
  return /^[\w.-]+$/.test(handle) ? `${network.base}${handle}` : value;
}

export function socialProblem(key: SocialKey, url: string): string | null {
  if (!url) return null;
  const network = SOCIAL_NETWORKS.find((n) => n.key === key)!;
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") throw new Error();
    host = parsed.hostname.replace(/^www\.|^m\./, "");
  } catch {
    return `${network.label}: endereço inválido. Cole o link do perfil ou digite o @.`;
  }
  if (!network.hosts.some((h) => host === h || host.endsWith(`.${h}`)))
    return `${network.label}: o link precisa ser do ${network.label}.`;
  return null;
}

export function contactProblems(contact: StoreContact): string[] {
  const problems: string[] = [];
  const phone = whatsappProblem(contact.whatsapp);
  if (phone) problems.push(phone);
  if (contact.whatsappMessage.length > MESSAGE_MAX)
    problems.push(`Mensagem do WhatsApp: no máximo ${MESSAGE_MAX} caracteres.`);
  for (const network of SOCIAL_NETWORKS) {
    const problem = socialProblem(network.key, contact.social[network.key] ?? "");
    if (problem) problems.push(problem);
  }
  return problems;
}

/** Linha do banco → contato, ignorando valores fora do formato. */
export function parseContact(row: unknown): StoreContact {
  if (!row || typeof row !== "object") return EMPTY_CONTACT;
  const r = row as Record<string, unknown>;
  const social: StoreContact["social"] = {};
  const raw = r["social"];
  if (raw && typeof raw === "object")
    for (const network of SOCIAL_NETWORKS) {
      const url = (raw as Record<string, unknown>)[network.key];
      if (typeof url === "string" && url && !socialProblem(network.key, url))
        social[network.key] = url;
    }
  const whatsapp = typeof r["whatsapp"] === "string" ? r["whatsapp"] : "";
  return {
    whatsapp: whatsappProblem(whatsapp) ? "" : whatsapp,
    whatsappMessage: typeof r["whatsapp_message"] === "string" ? r["whatsapp_message"] : "",
    whatsappPosition: r["whatsapp_position"] === "left" ? "left" : "right",
    social,
  };
}

/** Contato → linha do banco (só as redes preenchidas). */
export function contactRow(contact: StoreContact) {
  const social: Record<string, string> = {};
  for (const network of SOCIAL_NETWORKS) {
    const url = contact.social[network.key];
    if (url) social[network.key] = url;
  }
  return {
    whatsapp: contact.whatsapp,
    whatsapp_message: contact.whatsappMessage.trim(),
    whatsapp_position: contact.whatsappPosition,
    social,
  };
}
