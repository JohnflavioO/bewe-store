/**
 * Frete e cotação olham o produto, não a cor: soma as linhas do mesmo produto
 * (ex.: 1 preto + 1 tartaruga = 2 unidades) e ordena por id, para comparar com a cotação.
 */
export function sumByProduct(items: { id: string; qty: number }[]): { id: string; qty: number }[] {
  const totals = new Map<string, number>();
  for (const item of items) totals.set(item.id, (totals.get(item.id) ?? 0) + item.qty);
  return [...totals].map(([id, qty]) => ({ id, qty })).sort((a, b) => a.id.localeCompare(b.id));
}
