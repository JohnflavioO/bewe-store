import { beforeEach, describe, expect, it, vi } from "vitest";

const signUp = vi.fn();
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ auth: { signUp } }) }));

import { addressMetadata, authService, validateAddress, validateCustomer } from "./index";

const address = {
  CEP: "01310-100",
  Endereço: "Avenida Paulista",
  Número: "1000",
  Complemento: "",
  Bairro: "Bela Vista",
  Cidade: "São Paulo",
  Estado: "SP",
};
const access = {
  "E-mail": "Cliente@Exemplo.com",
  "Confirmar e-mail": "cliente@exemplo.com",
  Senha: "senha-segura-1",
};
const pf = {
  "Tipo de pessoa": "PF",
  "Nome completo": "Maria da Silva",
  CPF: "529.982.247-25",
  Telefone: "(11) 98888-7777",
};

beforeEach(() => {
  signUp.mockReset();
  signUp.mockResolvedValue({ data: { user: { identities: [{}] } }, error: null });
});

describe("validateCustomer", () => {
  it("valida pessoa física e jurídica", () => {
    expect(validateCustomer(pf)).toBeNull();
    expect(validateCustomer({ ...pf, CPF: "111.111.111-11" })).toBe("CPF inválido.");
    expect(
      validateCustomer({
        "Tipo de pessoa": "PJ",
        "Razão social": "Estúdio X Ltda",
        CNPJ: "11.222.333/0001-81",
        Responsável: "João",
        Telefone: "11988887777",
      }),
    ).toBeNull();
    expect(
      validateCustomer({
        "Tipo de pessoa": "PJ",
        "Razão social": "Estúdio X Ltda",
        CNPJ: "11.222.333/0001-82",
        Responsável: "João",
        Telefone: "11988887777",
      }),
    ).toBe("CNPJ inválido.");
    expect(validateCustomer({ ...pf, Telefone: "1234" })).toMatch(/Celular/);
  });
});

describe("validateAddress / addressMetadata", () => {
  it("exige CEP, endereço, número, bairro, cidade e UF", () => {
    expect(validateAddress(address)).toBeNull();
    expect(validateAddress({ ...address, CEP: "0131" })).toBe("CEP inválido.");
    expect(validateAddress({ ...address, Estado: "XX" })).toBe("Selecione o estado.");
  });
  it("grava no formato que o checkout lê", () => {
    expect(addressMetadata(address)).toEqual({
      shipping_cep: "01310100",
      shipping_street: "Avenida Paulista",
      shipping_number: "1000",
      shipping_complement: "",
      shipping_district: "Bela Vista",
      shipping_city: "São Paulo",
      shipping_state: "SP",
    });
  });
});

describe("authService.register", () => {
  it("cliente PF envia CPF e endereço, mantendo registration_type", async () => {
    await authService.register({ ...access, ...pf, ...address });
    const meta = signUp.mock.calls[0]![0].options.data;
    expect(signUp.mock.calls[0]![0].email).toBe("cliente@exemplo.com");
    expect(meta).toMatchObject({
      registration_type: "cliente",
      person_type: "PF",
      full_name: "Maria da Silva",
      cpf: "52998224725",
      phone: "11988887777",
      shipping_cep: "01310100",
      shipping_state: "SP",
    });
  });

  it("cliente PJ envia razão social, CNPJ e responsável", async () => {
    await authService.register({
      ...access,
      ...address,
      "Tipo de pessoa": "PJ",
      "Razão social": "Estúdio X Ltda",
      CNPJ: "11.222.333/0001-81",
      Responsável: "Ana",
      Telefone: "(11) 98888-7777",
    });
    expect(signUp.mock.calls[0]![0].options.data).toMatchObject({
      registration_type: "cliente",
      person_type: "PJ",
      company_name: "Estúdio X Ltda",
      cnpj: "11222333000181",
      responsible_name: "Ana",
      phone: "11988887777",
      shipping_city: "São Paulo",
    });
  });

  it("recusa CPF inválido antes de chamar o Supabase", async () => {
    await expect(
      authService.register({ ...access, ...pf, ...address, CPF: "123" }),
    ).rejects.toThrow("CPF inválido.");
    expect(signUp).not.toHaveBeenCalled();
  });

  it("recusa e-mails diferentes e endereço incompleto antes de chamar o Supabase", async () => {
    await expect(
      authService.register({
        ...access,
        "Confirmar e-mail": "outro@x.com",
        ...pf,
        ...address,
      }),
    ).rejects.toThrow(/e-mails não coincidem/);
    await expect(
      authService.register({ ...access, ...pf, ...address, Bairro: "" }),
    ).rejects.toThrow("Informe o bairro.");
    expect(signUp).not.toHaveBeenCalled();
  });
});
