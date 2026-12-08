import { apiFetch, ApiError } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";
import { isIeExempt, isValidCnpj, isValidCpf, isValidIe, onlyDigits, UFS } from "@/lib/br-docs";
import { loginAdmin } from "./adminAuth";

/** Retorna a primeira inconsistência do cadastro de revendedor, ou null. */
export function validateReseller(d: Record<string, string>): string | null {
  const uf = d["UF"] ?? "";
  if ((d["Razão social"]?.trim().length ?? 0) < 2) return "Informe a razão social.";
  if (!isValidCnpj(d["CNPJ"] ?? "")) return "CNPJ inválido.";
  if (!(UFS as readonly string[]).includes(uf)) return "Selecione a UF.";
  if (!isValidIe(d["Inscrição Estadual"] ?? "", uf))
    return `Inscrição Estadual inválida para ${uf}.`;
  if ((d["Responsável"]?.trim().length ?? 0) < 2) return "Informe o responsável.";
  const phone = onlyDigits(d["Telefone"] ?? "");
  if (phone.length < 10 || phone.length > 11) return "Telefone inválido (DDD + número).";
  return null;
}

const validPhone = (v: string | undefined) => {
  const p = onlyDigits(v ?? "");
  return p.length >= 10 && p.length <= 11;
};
const filled = (v: string | undefined, min = 2) => (v?.trim().length ?? 0) >= min;

/** Pessoa física ou jurídica no cadastro de cliente final. */
export type PersonType = "PF" | "PJ";

/** Primeira inconsistência do cadastro de cliente final (PF ou PJ), ou null. */
export function validateCustomer(d: Record<string, string>): string | null {
  if (d["Tipo de pessoa"] === "PJ") {
    if (!filled(d["Razão social"])) return "Informe a razão social.";
    if (!isValidCnpj(d["CNPJ"] ?? "")) return "CNPJ inválido.";
    if (!filled(d["Responsável"])) return "Informe o nome do responsável.";
  } else {
    if (!filled(d["Nome completo"], 3)) return "Informe seu nome completo.";
    if (!isValidCpf(d["CPF"] ?? "")) return "CPF inválido.";
  }
  if (!validPhone(d["Telefone"])) return "Celular inválido (DDD + número).";
  return null;
}

/** Primeira inconsistência do endereço, ou null. */
export function validateAddress(d: Record<string, string>): string | null {
  if (onlyDigits(d["CEP"] ?? "").length !== 8) return "CEP inválido.";
  if (!filled(d["Endereço"])) return "Informe o endereço.";
  if (!filled(d["Número"], 1)) return "Informe o número (ou S/N).";
  if (!filled(d["Bairro"])) return "Informe o bairro.";
  if (!filled(d["Cidade"])) return "Informe a cidade.";
  if (!(UFS as readonly string[]).includes(d["Estado"] ?? "")) return "Selecione o estado.";
  return null;
}

/** Endereço no formato que o checkout já usa para preencher a entrega. */
export function addressMetadata(d: Record<string, string>): Record<string, string> {
  return {
    shipping_cep: onlyDigits(d["CEP"] ?? ""),
    shipping_street: d["Endereço"]?.trim() ?? "",
    shipping_number: d["Número"]?.trim() ?? "",
    shipping_complement: d["Complemento"]?.trim() ?? "",
    shipping_district: d["Bairro"]?.trim() ?? "",
    shipping_city: d["Cidade"]?.trim() ?? "",
    shipping_state: d["Estado"] ?? "",
  };
}

/** Papéis cujo cadastro pede endereço (cliente compra; revendedor compra e precisa de UF). */
export const roleNeedsAddress = (role: Role) => role !== "afiliado";

export const healthService = {
  get: () => apiFetch<{ status: string; db: { status: string } }>("/health"),
};

export { catalogService } from "./catalog";

export type Role = "cliente" | "revendedor" | "afiliado";

export const authService = {
  requestPasswordReset: async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new ApiError("Informe o e-mail cadastrado.", 400);
    const { error } = await getSupabase().auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    if (error)
      throw new ApiError(
        "Não foi possível solicitar a recuperação. Tente novamente em instantes.",
        400,
      );
  },

  updatePassword: async (password: string) => {
    if (password.length < 8)
      throw new ApiError("A nova senha precisa ter pelo menos 8 caracteres.", 400);
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error)
      throw new ApiError("O link pode ter expirado. Solicite uma nova recuperação de senha.", 400);
  },

  login: async (email: string, password: string, admin = false) => {
    if (admin) return loginAdmin(email, password);

    const { error } = await getSupabase().auth.signInWithPassword({
      email: email.trim(),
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
  },

  register: async (role: Role, data: Record<string, string>) => {
    const supabase = getSupabase();

    const email = data["E-mail"]?.trim().toLowerCase();
    const password = data["Senha"];

    if (!email || !password) {
      throw new ApiError("Informe um e-mail e uma senha válidos.", 400);
    }
    if (
      data["Confirmar e-mail"] !== undefined &&
      data["Confirmar e-mail"].trim().toLowerCase() !== email
    ) {
      throw new ApiError("Os e-mails não coincidem. Confira os dois campos.", 400);
    }
    if (roleNeedsAddress(role)) {
      const problem = validateAddress(data);
      if (problem) throw new ApiError(problem, 400);
    }

    const metadata: Record<string, string> = {
      registration_type: role,
    };

    if (role === "cliente") {
      const problem = validateCustomer(data);
      if (problem) throw new ApiError(problem, 400);
      const personType: PersonType = data["Tipo de pessoa"] === "PJ" ? "PJ" : "PF";
      metadata["person_type"] = personType;
      if (personType === "PJ") {
        metadata["full_name"] = data["Razão social"]?.trim() ?? "";
        metadata["company_name"] = data["Razão social"]?.trim() ?? "";
        metadata["responsible_name"] = data["Responsável"]?.trim() ?? "";
        metadata["cnpj"] = onlyDigits(data["CNPJ"] ?? "");
      } else {
        metadata["full_name"] = data["Nome completo"]?.trim() ?? "";
        metadata["cpf"] = onlyDigits(data["CPF"] ?? "");
      }
      metadata["phone"] = onlyDigits(data["Telefone"] ?? "");
    } else if (role === "revendedor") {
      const problem = validateReseller(data);
      if (problem) throw new ApiError(problem, 400);
      const ie = data["Inscrição Estadual"]?.trim() ?? "";
      metadata["company_name"] = data["Razão social"]?.trim() ?? "";
      metadata["trade_name"] = data["Nome fantasia"]?.trim() ?? "";
      metadata["cnpj"] = onlyDigits(data["CNPJ"] ?? "");
      metadata["state_registration"] = isIeExempt(ie) ? "ISENTO" : onlyDigits(ie);
      metadata["uf"] = data["UF"] ?? "";
      metadata["full_name"] = data["Responsável"]?.trim() ?? "";
      metadata["phone"] = onlyDigits(data["Telefone"] ?? "");
    } else {
      if (!filled(data["Nome completo"], 3)) throw new ApiError("Informe seu nome completo.", 400);
      if (!isValidCpf(data["CPF"] ?? "")) throw new ApiError("CPF inválido.", 400);
      if (!validPhone(data["Telefone"]))
        throw new ApiError("Telefone inválido (DDD + número).", 400);
      metadata["full_name"] = data["Nome completo"]?.trim() ?? "";
      metadata["cpf"] = onlyDigits(data["CPF"] ?? "");
      metadata["phone"] = onlyDigits(data["Telefone"] ?? "");
    }
    if (roleNeedsAddress(role)) Object.assign(metadata, addressMetadata(data));

    const { data: signUpData, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: metadata,
      },
    });

    if (error) {
      throw new ApiError(
        error.message.includes("already registered")
          ? "Este e-mail já está cadastrado. Entre na sua conta ou recupere sua senha para continuar."
          : role === "revendedor" && error.message.includes("Database error")
            ? "Cadastro recusado: este CNPJ já está cadastrado ou os dados não passaram na validação."
            : "Não foi possível criar a conta. Confira os dados e tente novamente.",
        400,
      );
    }

    // Supabase may return an obfuscated success response for an existing email
    // when email confirmation is enabled. An empty identities array indicates
    // that no new identity was created; do not show the registration success screen.
    if (
      signUpData.user &&
      Array.isArray(signUpData.user.identities) &&
      signUpData.user.identities.length === 0
    ) {
      throw new ApiError(
        role === "revendedor"
          ? "Este e-mail já possui uma conta. Entre ou recupere sua senha; depois será possível concluir o cadastro de revendedor."
          : "Este e-mail já está cadastrado. Entre na sua conta ou recupere sua senha.",
        409,
      );
    }
  },
};

export type MyOrder = {
  id: string;
  status: "pending_payment" | "paid" | "rejected" | "cancelled" | "refund_required" | "refunded";
  total: number;
  currency: string;
  created_at: string;
  shipping_amount: number | null;
  /** Link hospedado de pagamento; só é útil enquanto o pedido aguarda pagamento. */
  provider_checkout_url: string | null;
  payment_link_created_at?: string | null;
  order_items: { name_snapshot: string; qty: number; unit_price: number }[];
};

export const ORDER_STATUS_LABEL: Record<MyOrder["status"], string> = {
  pending_payment: "Aguardando pagamento",
  paid: "Pago",
  rejected: "Pagamento recusado",
  cancelled: "Cancelado",
  refund_required: "Reembolso em processamento",
  refunded: "Reembolsado",
};

export const orderService = {
  create: async (
    items: { slug: string; qty: number }[],
    delivery: {
      name: string;
      document: string;
      phone: string;
      email: string;
      cep: string;
      street: string;
      number: string;
      complement: string;
      district: string;
      city: string;
      state: string;
    },
    idempotencyKey: string,
    shipping: { provider: string; service: string; quote_token: string },
    pickupAuthorization: { name: string; cpf: string; plate: string } | null,
    /** Cinee Pontos a usar como desconto (o servidor valida saldo e limite). */
    loyaltyPoints = 0,
  ): Promise<{ order_id: string; checkout_url: string; total: number }> => {
    const sb = getSupabase();
    const { data, error } = await sb.auth.getSession();
    if (error || !data.session)
      throw new ApiError("Entre na sua conta antes de finalizar a compra.", 401);
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idempotency_key: idempotencyKey,
        items: items.map((item) => ({ product_id: item.slug, qty: item.qty })),
        customer: {
          name: delivery.name,
          document: delivery.document,
          email: delivery.email,
          phone: delivery.phone,
        },
        address: {
          cep: delivery.cep,
          street: delivery.street,
          number: delivery.number,
          complement: delivery.complement,
          district: delivery.district,
          city: delivery.city,
          state: delivery.state,
        },
        shipping,
        pickup_authorization: pickupAuthorization,
        loyalty_points: loyaltyPoints > 0 ? Math.floor(loyaltyPoints) : 0,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      order_id?: string;
      checkout_url?: string;
      total?: number;
      error?: string;
    };
    if (!response.ok || !body.order_id || !body.checkout_url)
      throw new ApiError(body.error || "Não foi possível iniciar o pagamento.", response.status);
    return {
      order_id: body.order_id,
      checkout_url: body.checkout_url,
      total: Number(body.total ?? 0),
    };
  },
  /** Pedidos do próprio usuário (RLS da 0005). Antes da 0005, a tabela não existe => 501. */
  list: async (): Promise<MyOrder[]> => {
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    if (!s.session) throw new ApiError("Entre na sua conta para ver seus pedidos.", 401);
    const { data, error } = await sb
      .from("orders")
      .select(
        "id,status,total,currency,created_at,shipping_amount,provider_checkout_url,payment_link_created_at,order_items(name_snapshot,qty,unit_price)",
      )
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error)
      throw new ApiError(
        error.code === "PGRST205"
          ? "Os pedidos ainda não foram ativados no banco."
          : "Não foi possível carregar seus pedidos.",
        error.code === "PGRST205" ? 501 : 500,
      );
    return (data ?? []) as MyOrder[];
  },
  deleteUnpaid: async (orderId: string): Promise<void> => {
    const sb = getSupabase();
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    if (sessionError || !sessionData.session)
      throw new ApiError("Entre na sua conta para excluir o pedido.", 401);
    const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok)
      throw new ApiError(body.error || "Não foi possível excluir o pedido.", response.status);
  },
};

export const portalService = {
  section: (area: string, section: string) =>
    Promise.reject(
      new ApiError(`A seção “${section}” de ${area} ainda não está disponível na API.`, 501),
    ),
};
