import { describe, expect, it } from "vitest";
import { inviteRedirect } from "./administrators";

describe("inviteRedirect", () => {
  it("leva o convite à tela de criar senha da loja", () => {
    expect(inviteRedirect("https://bewe.shopconect.com.br")).toBe(
      "https://bewe.shopconect.com.br/criar-senha",
    );
    expect(inviteRedirect("https://bewe-store.vercel.app/")).toBe(
      "https://bewe-store.vercel.app/criar-senha",
    );
  });

  it("recusa endereços fora da lista do Supabase", () => {
    expect(inviteRedirect("https://site-qualquer.com")).toBeUndefined();
    expect(inviteRedirect("http://bewe.shopconect.com.br")).toBeUndefined();
    expect(inviteRedirect("nada")).toBeUndefined();
    expect(inviteRedirect(undefined)).toBeUndefined();
  });
});
