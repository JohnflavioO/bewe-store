import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ADMIN_SESSION_EXPIRED, ensureAdminSession, friendlyAdminError } from "./adminSession";

const NOW = 1_800_000_000_000;
const client = (session: unknown, refreshed: unknown = null) => {
  const refreshSession = vi.fn().mockResolvedValue({
    data: { session: refreshed },
    error: refreshed ? null : { message: "invalid" },
  });
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
      refreshSession,
    },
    refreshSession,
  } as unknown as SupabaseClient & { refreshSession: ReturnType<typeof vi.fn> };
};

describe("ensureAdminSession", () => {
  it("usa a sessão atual quando ainda está válida", async () => {
    const c = client({ expires_at: NOW / 1000 + 3600 });
    await expect(ensureAdminSession(c, () => NOW)).resolves.toBeTruthy();
    expect(c.refreshSession).not.toHaveBeenCalled();
  });

  it("renova o token quando está vencido ou perto de vencer", async () => {
    const c = client({ expires_at: NOW / 1000 - 10 }, { expires_at: NOW / 1000 + 3600 });
    await expect(ensureAdminSession(c, () => NOW)).resolves.toEqual({
      expires_at: NOW / 1000 + 3600,
    });
    expect(c.refreshSession).toHaveBeenCalled();
  });

  it("avisa que a sessão expirou quando não há sessão ou a renovação falha", async () => {
    await expect(ensureAdminSession(client(null), () => NOW)).rejects.toThrow(
      ADMIN_SESSION_EXPIRED,
    );
    await expect(
      ensureAdminSession(client({ expires_at: NOW / 1000 - 10 }), () => NOW),
    ).rejects.toThrow(ADMIN_SESSION_EXPIRED);
  });
});

describe("friendlyAdminError", () => {
  it("explica a recusa de permissão do storage e do banco", () => {
    expect(
      friendlyAdminError({
        statusCode: "403",
        message: "new row violates row-level security policy",
      }),
    ).toMatch(/Saia e entre novamente/);
    expect(friendlyAdminError({ code: "42501", message: "permission denied" })).toMatch(
      /Saia e entre novamente/,
    );
  });

  it("mantém outras mensagens", () => {
    expect(friendlyAdminError(new Error("Bucket not found"))).toBe("Bucket not found");
    expect(friendlyAdminError(null, "falhou")).toBe("falhou");
  });
});
