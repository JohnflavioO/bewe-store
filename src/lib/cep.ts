import { onlyDigits } from "@/lib/br-docs";

export type CepAddress = { street: string; district: string; city: string; state: string };

/**
 * Busca o endereço de um CEP no ViaCEP (serviço público, só recebe o CEP).
 * Devolve null quando o CEP não existe; lança erro quando o serviço não responde,
 * para a tela pedir o preenchimento manual.
 */
export async function lookupCep(
  cep: string,
  fetcher: typeof fetch = fetch,
): Promise<CepAddress | null> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetcher(`https://viacep.com.br/ws/${digits}/json/`, {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`ViaCEP ${response.status}`);
    const data = (await response.json()) as {
      erro?: boolean | string;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };
    if (data.erro) return null;
    return {
      street: data.logradouro ?? "",
      district: data.bairro ?? "",
      city: data.localidade ?? "",
      state: (data.uf ?? "").toUpperCase(),
    };
  } finally {
    clearTimeout(timer);
  }
}
