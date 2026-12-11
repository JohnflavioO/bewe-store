import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("Supabase login (cliente e administrador)", () => {
  const auth = { signInWithPassword: vi.fn(), signOut: vi.fn() };
  const rpc = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    auth.signInWithPassword.mockReset();
    auth.signOut.mockReset();
    rpc.mockReset();
    vi.doMock("@/lib/supabase", () => ({ getSupabase: () => ({ auth, rpc }) }));
  });
  afterEach(() => vi.doUnmock("@/lib/supabase"));

  it("admin entra só quando administra uma loja", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: "00000000-0000-4000-8000-000000000001", error: null });
    const { loginAdmin } = await import("./adminAuth");
    await loginAdmin(" Admin@Example.test ", "pw");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "admin@example.test",
      password: "pw",
    });
    expect(rpc).toHaveBeenCalledWith("my_admin_store_id");
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("conta sem papel admin é desconectada com 403", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: false, error: null });
    const { loginAdmin } = await import("./adminAuth");
    await expect(loginAdmin("u@example.test", "pw")).rejects.toMatchObject({ status: 403 });
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("conta de outra loja não entra pelo endereço desta loja", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    rpc.mockImplementation(async (name: string) => ({
      data: name === "my_admin_store_id" ? "loja-a" : "00000000-0000-4000-8000-000000000001",
      error: null,
    }));
    const { loginAdmin } = await import("./adminAuth");
    await expect(loginAdmin("a@example.test", "pw")).rejects.toMatchObject({
      status: 403,
      message: "Esta conta administra outra loja. Entre pelo endereço da sua loja.",
    });
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("senha errada retorna 401 sem expor a mensagem do servidor", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "sensitive-detail" } });
    const { loginAdmin } = await import("./adminAuth");
    await expect(loginAdmin("u@example.test", "x")).rejects.toMatchObject({
      status: 401,
      message: "E-mail ou senha inválidos.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("login de cliente usa o Supabase e não checa papel admin", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    const { authService } = await import("./index");
    await authService.login("c@example.test", "pw");
    expect(auth.signInWithPassword).toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
