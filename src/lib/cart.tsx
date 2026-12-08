import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** Carrinho local: guarda itens, quantidades e o limite de estoque conhecido. Preços e totais virão da API. */
export type CartItem = {
  slug: string;
  name: string;
  image?: string | null;
  qty: number;
  maxQty?: number | null;
  /** Cor escolhida, quando o produto tem escolha de cor. */
  color?: string | null;
};

/** Identifica a linha do carrinho: o mesmo produto em cores diferentes ocupa linhas separadas. */
export const cartKey = (item: { slug: string; color?: string | null }) =>
  `${item.slug}|${item.color ?? ""}`;

/** Limita a quantidade entre 1 e o estoque conhecido (null = sem limite informado). */
/** Só vende com estoque conhecido e positivo (estoque "não informado" não é vendável). */
export const canSell = (p: { stock?: number | null; inStock?: boolean | null }) =>
  p.inStock !== false && typeof p.stock === "number" && p.stock > 0;

export function clampQty(qty: number, maxQty?: number | null): number {
  const n = Number.isFinite(qty) ? Math.floor(qty) : 1;
  const min = Math.max(1, n);
  return maxQty != null ? Math.min(min, Math.max(0, maxQty)) : min;
}

type Cart = {
  items: CartItem[];
  /** Retorna false quando o estoque disponível já está todo no carrinho. */
  add: (item: Omit<CartItem, "qty"> & { qty?: number }) => boolean;
  /** `key` vem de cartKey(item). */
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  count: number;
  drawerOpen: boolean;
  closeDrawer: () => void;
  openDrawer: () => void;
};

const Ctx = createContext<Cart | null>(null);
const KEY = "bewe-cart";

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setItems(JSON.parse(raw) as CartItem[]);
    } catch {
      /* ignora */
    }
  }, []);
  const save = (next: CartItem[]) => {
    setItems(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };
  const value: Cart = {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    drawerOpen,
    closeDrawer: () => setDrawerOpen(false),
    openDrawer: () => setDrawerOpen(true),
    add: (item) => {
      const max = item.maxQty ?? null;
      const requestedQty = clampQty(item.qty ?? 1, max);
      if (max !== null && (max <= 0 || requestedQty <= 0)) return false;
      const key = cartKey(item);
      const found = items.find((i) => cartKey(i) === key);
      const nextQty = (found?.qty ?? 0) + requestedQty;
      // O estoque é do produto: soma todas as cores dele já no carrinho.
      const sameProduct = items
        .filter((i) => i.slug === item.slug && cartKey(i) !== key)
        .reduce((n, i) => n + i.qty, 0);
      if (max !== null && nextQty + sameProduct > max) return false;
      save(
        found
          ? items.map((i) =>
              cartKey(i) === key
                ? { ...i, image: item.image ?? i.image ?? null, maxQty: max, qty: nextQty }
                : i,
            )
          : [
              ...items,
              {
                slug: item.slug,
                name: item.name,
                image: item.image ?? null,
                maxQty: max,
                qty: requestedQty,
                color: item.color ?? null,
              },
            ],
      );
      setDrawerOpen(true);
      return true;
    },
    setQty: (key, qty) =>
      save(
        items.map((i) => {
          if (cartKey(i) !== key) return i;
          const others = items
            .filter((o) => o.slug === i.slug && cartKey(o) !== key)
            .reduce((n, o) => n + o.qty, 0);
          const limit = i.maxQty != null ? Math.max(1, i.maxQty - others) : null;
          return { ...i, qty: clampQty(qty, limit) };
        }),
      ),
    remove: (key) => save(items.filter((i) => cartKey(i) !== key)),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart fora do CartProvider");
  return c;
}
