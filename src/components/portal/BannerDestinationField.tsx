import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { LayoutGrid, Link2, Package, Tags } from "lucide-react";
import { targetToUrl, urlToTarget, type BannerTarget } from "@/lib/bannerLink";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import { CATEGORIES_KEY, listCategories } from "@/services/productCategories";

const OPTIONS = [
  { kind: "catalog", label: "Todos os produtos", icon: LayoutGrid },
  { kind: "category", label: "Uma categoria", icon: Tags },
  { kind: "product", label: "Um produto", icon: Package },
  { kind: "custom", label: "Link livre", icon: Link2 },
] as const;

/**
 * Para onde o banner leva: escolhe o tipo e depois a categoria ou o produto cadastrados.
 * Grava como URL (o mesmo campo button_url de antes).
 */
export function BannerDestinationField({
  url,
  onChange,
  fieldClassName,
}: {
  url: string;
  onChange: (url: string) => void;
  fieldClassName: string;
}) {
  const target = urlToTarget(url);
  const categories = useQuery({ queryKey: CATEGORIES_KEY, queryFn: listCategories, retry: false });
  const products = useQuery({
    queryKey: ["admin", "supabase-products"],
    queryFn: createSupabaseCatalog().listAdmin,
    retry: false,
  });
  // Categorias do cadastro; sem ele, as usadas pelos produtos.
  const categoryNames = useMemo(() => {
    if (categories.data) return categories.data.map((c) => c.name);
    return [...new Set((products.data ?? []).map((p) => p.category).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    );
  }, [categories.data, products.data]);
  const productList = useMemo(
    () => [...(products.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [products.data],
  );
  const set = (next: BannerTarget) => onChange(targetToUrl(next));
  const pick = (kind: BannerTarget["kind"]) => {
    if (kind === target.kind) return;
    if (kind === "catalog") set({ kind });
    if (kind === "category") set({ kind, category: "" });
    if (kind === "product") set({ kind, productId: "" });
    if (kind === "custom") set({ kind, url: "https://" });
  };
  // Categoria/produto ainda não escolhidos: a URL fica incompleta e o salvar avisa.
  const categoryValue = target.kind === "category" ? target.category : "";
  const productValue = target.kind === "product" ? target.productId : "";
  const productMissing =
    !!productValue && !products.isPending && !productList.some((p) => p.slug === productValue);

  return (
    <div className="min-w-0 space-y-2 text-sm font-medium xl:col-span-2">
      <p>Para onde o banner leva</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
        {OPTIONS.map((option) => {
          const active = option.kind === target.kind;
          return (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => pick(option.kind)}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition ${active ? "border-sidebar-primary bg-sidebar-primary/10 text-sidebar-primary" : "bg-card text-slate-600 hover:bg-secondary"}`}
            >
              <option.icon className="size-4" />
              {option.label}
            </button>
          );
        })}
      </div>

      {target.kind === "catalog" && (
        <p className="text-xs font-normal text-muted-foreground">
          Abre o catálogo com todos os produtos.
        </p>
      )}

      {target.kind === "category" && (
        <label className="block">
          <span className="sr-only">Categoria</span>
          <select
            className={fieldClassName}
            value={categoryValue}
            onChange={(e) => set({ kind: "category", category: e.target.value })}
          >
            <option value="">
              {categories.isPending ? "Carregando categorias…" : "Escolha a categoria"}
            </option>
            {categoryValue && !categoryNames.includes(categoryValue) && (
              <option value={categoryValue}>{categoryValue}</option>
            )}
            {categoryNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Abre o catálogo já filtrado nessa categoria.
            {!categories.isPending &&
              categoryNames.length === 0 &&
              " Nenhuma categoria cadastrada ainda: crie em Categorias, no menu."}
          </span>
        </label>
      )}

      {target.kind === "product" && (
        <label className="block">
          <span className="sr-only">Produto</span>
          <select
            className={fieldClassName}
            value={productValue}
            onChange={(e) => set({ kind: "product", productId: e.target.value })}
          >
            <option value="">
              {products.isPending ? "Carregando produtos…" : "Escolha o produto"}
            </option>
            {productMissing && <option value={productValue}>Produto não encontrado</option>}
            {productList.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
                {p.status === "draft" ? " (rascunho, não aparece na loja)" : ""}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Abre a página desse produto.
            {productMissing && " O produto escolhido antes foi excluído: escolha outro."}
          </span>
        </label>
      )}

      {target.kind === "custom" && (
        <label className="block">
          <span className="sr-only">Link</span>
          <input
            className={fieldClassName}
            value={target.url}
            onChange={(e) => set({ kind: "custom", url: e.target.value })}
            placeholder="https://… ou /pagina-da-loja"
          />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Um endereço de fora (começando com https://) ou uma página da loja (começando com /).
          </span>
        </label>
      )}
    </div>
  );
}
