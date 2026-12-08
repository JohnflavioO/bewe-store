import { describe, expect, it, vi } from "vitest";
import { lookupCep } from "./cep";
import { formatCep, formatCnpj, formatCpf, formatPhone, isValidCpf } from "./br-docs";

const reply = (body: unknown, ok = true) =>
  vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  }) as unknown as typeof fetch;

describe("lookupCep", () => {
  it("devolve o endereço do ViaCEP", async () => {
    const fetcher = reply({
      logradouro: "Avenida Paulista",
      bairro: "Bela Vista",
      localidade: "São Paulo",
      uf: "sp",
    });
    await expect(lookupCep("01310-100", fetcher)).resolves.toEqual({
      street: "Avenida Paulista",
      district: "Bela Vista",
      city: "São Paulo",
      state: "SP",
    });
    expect((fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
      "https://viacep.com.br/ws/01310100/json/",
    );
  });
  it("CEP inexistente devolve null; falha do serviço lança erro", async () => {
    await expect(lookupCep("99999999", reply({ erro: true }))).resolves.toBeNull();
    await expect(lookupCep("123", reply({}))).resolves.toBeNull();
    await expect(lookupCep("01310100", reply({}, false))).rejects.toThrow();
  });
});

describe("documentos e máscaras", () => {
  it("valida CPF", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
  });
  it("formata enquanto digita", () => {
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(formatCpf("5299")).toBe("529.9");
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatCep("01310100")).toBe("01310-100");
    expect(formatPhone("11988887777")).toBe("(11) 98888-7777");
    expect(formatPhone("1133334444")).toBe("(11) 3333-4444");
  });
});
