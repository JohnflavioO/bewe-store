import { ApiError } from "@/lib/api";
import { currentStoreId, myAdminStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";

/**
 * Autentica pelo Supabase existente e exige o papel administrativo no banco.
 * Não depende de uma API Node.js externa nem de tokens armazenados em memória.
 */
export async function loginAdmin(email: string, password: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    throw new ApiError(
      error.message.includes("Email not confirmed")
        ? "Confirme seu e-mail antes de entrar."
        : "E-mail ou senha inválidos.",
      401,
    );
  }

  const store = await myAdminStoreId().catch(() => null);

  if (!store) {
    await supabase.auth.signOut();
    throw new ApiError("Esta conta não possui permissão de administrador.", 403);
  }

  // A conta precisa administrar a loja deste endereço (cada loja entra pelo próprio site).
  const site = await currentStoreId().catch(() => null);
  if (site && site !== store) {
    await supabase.auth.signOut();
    throw new ApiError("Esta conta administra outra loja. Entre pelo endereço da sua loja.", 403);
  }
}
