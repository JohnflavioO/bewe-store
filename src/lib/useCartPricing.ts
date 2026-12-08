import { useQuery } from "@tanstack/react-query";
import type { CartItem } from "@/lib/cart";
import { catalogService } from "@/services";

export type CartLinePricing = {
  currency: string | null;
  unitPrice: number;
  lineTotal: number;
};

/**
 * Valores exibidos no carrinho e no checkout. São sempre estimativas lidas do catálogo:
 * o valor cobrado é recalculado pelo servidor ao criar o pedido.
 */
export function useCartPricing(items: CartItem[]) {
  const catalogQuery = useQuery({
    queryKey: ["cart-product-thumbnails"],
    queryFn: () => catalogService.list(),
    staleTime: 60_000,
    retry: false,
  });
  const matches = (product: { slug: string; name: string }, item: CartItem) =>
    product.slug === item.slug || product.name === item.name;
  const catalogProduct = (item: CartItem) =>
    catalogQuery.data?.products.find((product) => matches(product, item));
  const imageFor = (item: CartItem) => item.image ?? catalogProduct(item)?.images?.[0];

  const lineFor = (item: CartItem): CartLinePricing | null => {
    const product = catalogProduct(item);
    if (!product || product.customerPrice == null) return null;
    return {
      currency: product.currency,
      unitPrice: product.customerPrice,
      lineTotal: Math.round(product.customerPrice * item.qty * 100) / 100,
    };
  };

  const lines = items.map(lineFor);
  const complete = items.length > 0 && lines.every((line) => line !== null);
  const subtotal = complete
    ? Math.round(lines.reduce((sum, line) => sum + (line?.lineTotal ?? 0), 0) * 100) / 100
    : null;

  return {
    imageFor,
    lineFor,
    subtotal,
    currency: lines.find((line) => line !== null)?.currency ?? "BRL",
    /** Há itens sem preço disponível. */
    hasUnpriced: items.length > 0 && !complete,
    isPending: catalogQuery.isPending,
    isError: catalogQuery.isError,
  };
}
