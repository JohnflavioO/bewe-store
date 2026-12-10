import { describe, expect, it } from "vitest";
import {
  contactProblems,
  contactRow,
  EMPTY_CONTACT,
  formatWhatsapp,
  normalizeSocial,
  normalizeWhatsapp,
  parseContact,
  whatsappUrl,
} from "./storeContact";

describe("WhatsApp da loja", () => {
  it("aceita o número como o lojista digita e põe o 55", () => {
    expect(normalizeWhatsapp("(11) 98765-4321")).toBe("5511987654321");
    expect(normalizeWhatsapp("+55 11 98765-4321")).toBe("5511987654321");
    expect(normalizeWhatsapp("1134567890")).toBe("551134567890");
    expect(formatWhatsapp("5511987654321")).toBe("+55 (11) 98765-4321");
  });
  it("monta o link com a mensagem pronta", () => {
    expect(whatsappUrl({ whatsapp: "5511987654321", whatsappMessage: "Olá! Vim pelo site" })).toBe(
      "https://wa.me/5511987654321?text=Ol%C3%A1!%20Vim%20pelo%20site",
    );
    expect(whatsappUrl({ whatsapp: "5511987654321", whatsappMessage: " " })).toBe(
      "https://wa.me/5511987654321",
    );
  });
  it("recusa número incompleto", () => {
    expect(
      contactProblems({ ...EMPTY_CONTACT, whatsapp: normalizeWhatsapp("98765-4321") }),
    ).toHaveLength(1);
    expect(contactProblems(EMPTY_CONTACT)).toEqual([]);
  });
});

describe("redes sociais", () => {
  it("transforma @, nome ou link sem https no endereço completo", () => {
    expect(normalizeSocial("instagram", "@bewe.acessorios")).toBe(
      "https://instagram.com/bewe.acessorios",
    );
    expect(normalizeSocial("tiktok", "bewe")).toBe("https://tiktok.com/@bewe");
    expect(normalizeSocial("facebook", "www.facebook.com/bewe")).toBe("https://facebook.com/bewe");
    expect(normalizeSocial("youtube", "http://youtube.com/@bewe")).toBe(
      "https://youtube.com/@bewe",
    );
    expect(normalizeSocial("instagram", "")).toBe("");
  });
  it("recusa link de outro site no campo da rede", () => {
    const contact = { ...EMPTY_CONTACT, social: { instagram: "https://facebook.com/bewe" } };
    expect(contactProblems(contact)[0]).toMatch(/Instagram/);
    expect(
      contactProblems({
        ...EMPTY_CONTACT,
        social: { instagram: "https://www.instagram.com/bewe" },
      }),
    ).toEqual([]);
  });
  it("vai e volta do banco sem perder nada", () => {
    const contact = {
      whatsapp: "5511987654321",
      whatsappMessage: "Olá!",
      whatsappPosition: "left" as const,
      social: { instagram: "https://instagram.com/bewe", youtube: "https://youtube.com/@bewe" },
    };
    expect(parseContact(contactRow(contact))).toEqual(contact);
    expect(parseContact(null)).toEqual(EMPTY_CONTACT);
  });
});
