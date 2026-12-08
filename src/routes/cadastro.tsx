import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { PasswordField, PasswordMatchHint } from "@/components/auth/PasswordField";
import { SiteShell } from "@/components/shop/SiteShell";
import { ErrorState } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authService, roleNeedsAddress, type PersonType, type Role } from "@/services";
import { formatCep, formatCnpj, formatCpf, formatPhone, onlyDigits, UFS } from "@/lib/br-docs";
import { lookupCep } from "@/lib/cep";
import {
  Building2,
  CheckCircle2,
  Info,
  KeyRound,
  Loader2,
  MapPin,
  Search,
  UserRound,
} from "lucide-react";

export const Route = createFileRoute("/cadastro")({
  validateSearch: (search: Record<string, unknown>): { tipo?: Role; redirect?: "/checkout" } => ({
    ...(search["tipo"] === "afiliado" ||
    search["tipo"] === "revendedor" ||
    search["tipo"] === "cliente"
      ? { tipo: search["tipo"] }
      : {}),
    ...(search["redirect"] === "/checkout" ? { redirect: "/checkout" } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Cadastro | Cinee" },
      {
        name: "description",
        content: "Crie sua conta como cliente, revendedor ou afiliado da MCI.",
      },
      { property: "og:title", content: "Cadastro | Cinee" },
      {
        property: "og:description",
        content: "Crie sua conta como cliente, revendedor ou afiliado da MCI.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Register,
});

const roleInfo: Record<Role, { label: string; desc: string }> = {
  cliente: { label: "Cliente", desc: "Compras para uso próprio" },
  revendedor: { label: "Revendedor", desc: "Empresas com CNPJ" },
  afiliado: { label: "Afiliado", desc: "Indique e ganhe comissão" },
};
const fieldCls = "mt-2 h-11 focus-visible:border-brand focus-visible:ring-brand/30";
const selectCls =
  "mt-2 h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30";
const masks: Record<string, (v: string) => string> = {
  CPF: formatCpf,
  CNPJ: formatCnpj,
  Telefone: formatPhone,
  CEP: formatCep,
};

type Form = Record<string, string>;
const emptyForm = (): Form => ({ "Tipo de pessoa": "PF" });

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof UserRound;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="rounded-xl border border-border p-5 sm:p-6">
      <legend className="-ml-1 flex items-center gap-2 px-1 text-sm font-bold text-foreground">
        <Icon className="size-4 text-brand" />
        {title}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Register() {
  const { tipo, redirect } = Route.useSearch();
  const [role, setRole] = useState<Role>(tipo ?? "cliente");
  const [form, setForm] = useState<Form>(emptyForm);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [localError, setLocalError] = useState("");
  const [cepStatus, setCepStatus] = useState<"idle" | "loading" | "found" | "notfound" | "error">(
    "idle",
  );
  const lastCep = useRef("");
  const numberRef = useRef<HTMLInputElement>(null);
  const m = useMutation({ mutationFn: (data: Form) => authService.register(role, data) });

  const personType = (form["Tipo de pessoa"] ?? "PF") as PersonType;
  const set = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: masks[key] ? masks[key](value) : value }));
    setLocalError("");
  };
  const value = (key: string) => form[key] ?? "";

  const searchCep = async (raw: string) => {
    const digits = onlyDigits(raw);
    if (digits.length !== 8 || digits === lastCep.current) return;
    lastCep.current = digits;
    setCepStatus("loading");
    try {
      const address = await lookupCep(digits);
      if (!address) {
        setCepStatus("notfound");
        return;
      }
      setForm((f) => ({
        ...f,
        Endereço: address.street || f["Endereço"] || "",
        Bairro: address.district || f["Bairro"] || "",
        Cidade: address.city || f["Cidade"] || "",
        Estado: (UFS as readonly string[]).includes(address.state)
          ? address.state
          : f["Estado"] || "",
      }));
      setCepStatus("found");
      numberRef.current?.focus();
    } catch {
      lastCep.current = "";
      setCepStatus("error");
    }
  };

  const changeRole = (r: Role) => {
    setRole(r);
    setPassword("");
    setConfirmation("");
    setLocalError("");
    m.reset();
  };

  const text = (
    key: string,
    label: string,
    opts: {
      required?: boolean;
      type?: string;
      placeholder?: string;
      full?: boolean;
      hint?: string;
      autoComplete?: string;
      inputMode?: "numeric" | "tel" | "email" | "text";
      onBlur?: () => void;
      inputRef?: React.Ref<HTMLInputElement>;
    } = {},
  ) => (
    <div className={opts.full ? "sm:col-span-2" : ""}>
      <Label htmlFor={key}>
        {label}
        {opts.required === false && (
          <span className="font-normal text-muted-foreground"> (opcional)</span>
        )}
      </Label>
      <Input
        id={key}
        ref={opts.inputRef}
        required={opts.required !== false}
        type={opts.type ?? "text"}
        value={value(key)}
        placeholder={opts.placeholder}
        autoComplete={opts.autoComplete}
        inputMode={opts.inputMode}
        onBlur={opts.onBlur}
        onChange={(e) => {
          set(key, e.target.value);
          if (key === "CEP") {
            setCepStatus("idle");
            if (onlyDigits(e.target.value).length === 8) void searchCep(e.target.value);
          }
        }}
        disabled={m.isPending}
        className={fieldCls}
      />
      {opts.hint && <p className="mt-1.5 text-xs text-muted-foreground">{opts.hint}</p>}
    </div>
  );

  if (m.isSuccess) {
    return (
      <SiteShell>
        <div className="mx-auto max-w-lg px-4 py-16">
          <div className="rounded-xl border border-border bg-card p-8 shadow-sm">
            <CheckCircle2 className="size-8 text-success" />
            <h1 className="mt-4 font-display text-3xl font-bold">Cadastro enviado</h1>
            <p className="mt-3 text-muted-foreground">
              {role === "revendedor"
                ? "Seu cadastro de revendedor está Pendente. Confirme seu e-mail; o Portal do Revendedor será liberado após a aprovação do administrador."
                : "Confirme seu e-mail para acessar sua conta."}
            </p>
            {redirect === "/checkout" && (
              <Link
                to="/entrar"
                search={{ redirect: "/checkout" }}
                className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#ff681f] px-4 text-sm font-bold text-white transition hover:bg-[#e95712]"
              >
                Entrar e continuar a compra
              </Link>
            )}
          </div>
        </div>
      </SiteShell>
    );
  }

  const needsAddress = roleNeedsAddress(role);
  return (
    <SiteShell>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-9">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-brand">Nova conta</p>
          <h1 className="mt-3 font-display text-3xl font-bold">Criar conta</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Escolha o tipo de conta que melhor descreve você. Já tem conta?{" "}
            <Link to="/entrar" className="font-semibold text-brand hover:underline">
              Entrar
            </Link>
          </p>
          <div
            role="radiogroup"
            aria-label="Tipo de conta"
            className="mt-6 grid gap-3 sm:grid-cols-3"
          >
            {(Object.keys(roleInfo) as Role[]).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => changeRole(r)}
                className={`rounded-lg border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${role === r ? "border-brand bg-brand/5 ring-1 ring-brand" : "border-border hover:border-foreground/30"}`}
              >
                <span className="block font-semibold">{roleInfo[r].label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{roleInfo[r].desc}</span>
              </button>
            ))}
          </div>
          {role === "revendedor" && (
            <div className="mt-5 flex gap-3 border-l-2 border-brand bg-secondary p-4 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-brand" />
              <p>
                O cadastro de revendedor passa por aprovação antes de liberar preços exclusivos.
              </p>
            </div>
          )}
          <form
            key={role}
            noValidate
            className="mt-7 space-y-6 border-t border-border pt-7"
            onSubmit={(e) => {
              e.preventDefault();
              if (!e.currentTarget.checkValidity()) {
                e.currentTarget.reportValidity();
                return;
              }
              if (
                value("E-mail").trim().toLowerCase() !==
                value("Confirmar e-mail").trim().toLowerCase()
              ) {
                setLocalError("Os e-mails não coincidem. Confira os dois campos.");
                return;
              }
              if (password.length < 8) {
                setLocalError("A senha precisa ter pelo menos 8 caracteres.");
                return;
              }
              if (password !== confirmation) {
                setLocalError("As senhas não coincidem. Confira os dois campos.");
                return;
              }
              const data: Form = { ...form, Senha: password };
              // A UF do revendedor (usada na Inscrição Estadual) é o estado do endereço.
              if (role === "revendedor") data["UF"] = form["Estado"] ?? "";
              m.mutate(data);
            }}
          >
            <Section icon={KeyRound} title="Dados de acesso">
              {text("E-mail", "E-mail", {
                type: "email",
                autoComplete: "email",
                inputMode: "email",
              })}
              {text("Confirmar e-mail", "Confirmar e-mail", {
                type: "email",
                autoComplete: "off",
                inputMode: "email",
              })}
              <div>
                <PasswordField
                  id="Senha"
                  name="Senha"
                  label="Crie uma senha"
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    setLocalError("");
                  }}
                  onGenerated={setConfirmation}
                  showGenerator
                  disabled={m.isPending}
                  className={fieldCls}
                />
              </div>
              <div>
                <PasswordField
                  id="Confirmar-senha"
                  label="Confirmar senha"
                  value={confirmation}
                  onChange={(v) => {
                    setConfirmation(v);
                    setLocalError("");
                  }}
                  autoComplete="new-password"
                  disabled={m.isPending}
                  showGenerator={false}
                  className={fieldCls}
                />
                <PasswordMatchHint password={password} confirmation={confirmation} />
              </div>
            </Section>

            {role === "cliente" && (
              <div role="radiogroup" aria-label="Tipo de cadastro" className="flex flex-wrap gap-2">
                {(["PF", "PJ"] as PersonType[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={personType === p}
                    onClick={() => set("Tipo de pessoa", p)}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition ${personType === p ? "border-brand bg-brand/10 text-brand" : "border-border text-muted-foreground hover:border-foreground/30"}`}
                  >
                    {p === "PF" ? (
                      <UserRound className="size-4" />
                    ) : (
                      <Building2 className="size-4" />
                    )}
                    {p === "PF" ? "Pessoa física" : "Pessoa jurídica"}
                  </button>
                ))}
              </div>
            )}

            {role === "revendedor" ? (
              <Section icon={Building2} title="Dados da empresa">
                {text("Razão social", "Razão social", { full: true, autoComplete: "organization" })}
                {text("Nome fantasia", "Nome fantasia", { required: false })}
                {text("CNPJ", "CNPJ", { placeholder: "00.000.000/0000-00", inputMode: "numeric" })}
                {text("Inscrição Estadual", "Inscrição Estadual", {
                  placeholder: "Somente números, ou ISENTO",
                  hint: "Validada pelo estado informado no endereço.",
                })}
                {text("Responsável", "Responsável", { autoComplete: "name" })}
                {text("Telefone", "Telefone", {
                  placeholder: "(00) 00000-0000",
                  inputMode: "tel",
                  autoComplete: "tel",
                })}
              </Section>
            ) : role === "cliente" && personType === "PJ" ? (
              <Section icon={Building2} title="Dados da empresa">
                {text("Razão social", "Razão social", { full: true, autoComplete: "organization" })}
                {text("CNPJ", "CNPJ", { placeholder: "00.000.000/0000-00", inputMode: "numeric" })}
                {text("Responsável", "Nome do responsável", { autoComplete: "name" })}
                {text("Telefone", "Celular", {
                  placeholder: "(00) 00000-0000",
                  inputMode: "tel",
                  autoComplete: "tel",
                })}
              </Section>
            ) : (
              <Section icon={UserRound} title="Dados pessoais">
                {text("Nome completo", "Nome completo", { full: true, autoComplete: "name" })}
                {text("CPF", "CPF", {
                  placeholder: "000.000.000-00",
                  inputMode: "numeric",
                  hint:
                    role === "cliente"
                      ? "Usado na nota fiscal e na entrega."
                      : "Usado para os pagamentos de comissão.",
                })}
                {text("Telefone", "Celular", {
                  placeholder: "(00) 00000-0000",
                  inputMode: "tel",
                  autoComplete: "tel",
                })}
              </Section>
            )}

            {needsAddress && (
              <Section
                icon={MapPin}
                title={role === "revendedor" ? "Endereço da empresa" : "Endereço de entrega"}
              >
                <div>
                  <Label htmlFor="CEP">CEP</Label>
                  <div className="relative">
                    <Input
                      id="CEP"
                      required
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      value={value("CEP")}
                      disabled={m.isPending}
                      onChange={(e) => {
                        set("CEP", e.target.value);
                        setCepStatus("idle");
                        if (onlyDigits(e.target.value).length === 8) void searchCep(e.target.value);
                      }}
                      onBlur={() => void searchCep(value("CEP"))}
                      className={`${fieldCls} pr-10`}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 mt-1 -translate-y-1/2 text-muted-foreground">
                      {cepStatus === "loading" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Search className="size-4" />
                      )}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {cepStatus === "found" ? (
                      "Endereço encontrado. Confira e informe o número."
                    ) : cepStatus === "notfound" ? (
                      "CEP não encontrado. Preencha o endereço abaixo."
                    ) : cepStatus === "error" ? (
                      "Não foi possível consultar o CEP agora. Preencha manualmente."
                    ) : (
                      <a
                        href="https://buscacepinter.correios.com.br/app/endereco/index.php"
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-brand hover:underline"
                      >
                        Não sei meu CEP
                      </a>
                    )}
                  </p>
                </div>
                <div className="hidden sm:block" />
                {text("Endereço", "Endereço", {
                  full: true,
                  autoComplete: "address-line1",
                  placeholder: "Rua, avenida…",
                })}
                {text("Número", "Número", { placeholder: "Ex.: 120 ou S/N", inputRef: numberRef })}
                {text("Complemento", "Complemento", {
                  required: false,
                  autoComplete: "address-line2",
                  placeholder: "Apto, sala, bloco…",
                })}
                {text("Bairro", "Bairro")}
                {text("Cidade", "Cidade", { autoComplete: "address-level2" })}
                <div>
                  <Label htmlFor="Estado">Estado</Label>
                  <select
                    id="Estado"
                    required
                    value={value("Estado")}
                    onChange={(e) => set("Estado", e.target.value)}
                    disabled={m.isPending}
                    className={selectCls}
                  >
                    <option value="" disabled>
                      Selecione
                    </option>
                    {UFS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </Section>
            )}

            {(localError || m.isError) && (
              <div role="alert">
                {localError ? (
                  <p className="text-sm text-destructive">{localError}</p>
                ) : (
                  <ErrorState message={m.error!.message} />
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Usamos seus dados apenas para criar a conta, emitir nota fiscal e entregar seus
              pedidos.
            </p>
            <Button
              type="submit"
              size="lg"
              className="h-12 w-full bg-graphite text-graphite-foreground hover:bg-brand hover:text-brand-foreground"
              disabled={m.isPending}
            >
              {m.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Enviando…
                </>
              ) : (
                "Criar conta"
              )}
            </Button>
          </form>
        </div>
      </div>
    </SiteShell>
  );
}
