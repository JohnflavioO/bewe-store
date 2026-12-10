import { useState } from "react";
import { adminStoreId } from "@/lib/currentStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  LoaderCircle,
  Pencil,
  Plus,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import {
  CATEGORIES_KEY,
  CATEGORIES_MIGRATION,
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
  reorderCategories,
  validateCategoryName,
  type ProductCategory,
} from "@/services/productCategories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Admin → Categorias: cadastrar, renomear, ordenar e excluir categorias de produto. */
export function AdminCategoriesSection() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = useQuery({ queryKey: CATEGORIES_KEY, queryFn: listCategories, retry: false });
  const counts = useQuery({
    queryKey: ["admin", "category-counts"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("products")
        .select("category")
        .eq("store_id", await adminStoreId());
      if (error) throw new Error(error.message);
      const map = new Map<string, number>();
      for (const row of (data ?? []) as { category: string | null }[]) {
        const key = row.category?.trim().toLowerCase();
        if (key) map.set(key, (map.get(key) ?? 0) + 1);
      }
      return map;
    },
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: CATEGORIES_KEY });
    await qc.invalidateQueries({ queryKey: ["admin", "category-counts"] });
    await qc.invalidateQueries({ queryKey: ["admin", "supabase-products"] });
    await qc.invalidateQueries({ queryKey: ["catalog"] });
  };
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  };

  if (categories.isPending)
    return <p className="text-sm text-muted-foreground">Carregando categorias…</p>;
  if (categories.isError)
    return <p className="text-sm text-destructive">{categories.error.message}</p>;
  if (categories.data === null)
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-semibold">Falta preparar o banco para as categorias.</p>
        <p className="mt-1">
          Aplique no Supabase (SQL Editor) a atualização{" "}
          <code className="rounded bg-white px-1">{CATEGORIES_MIGRATION}</code> e recarregue esta
          página.
        </p>
      </div>
    );

  const list: ProductCategory[] = categories.data;
  const add = () => {
    const problem = validateCategoryName(name, list);
    if (problem) {
      toast.error(problem);
      return;
    }
    void run(async () => {
      await createCategory(name, list.length + 1);
      setName("");
    }, "Categoria criada.");
  };
  const saveEdit = () => {
    if (!editing) return;
    const problem = validateCategoryName(editing.name, list, editing.id);
    if (problem) {
      toast.error(problem);
      return;
    }
    void run(async () => {
      await renameCategory(editing.id, editing.name);
      setEditing(null);
    }, "Categoria renomeada. Os produtos dela foram atualizados.");
  };
  const move = (index: number, delta: number) => {
    const next = [...list];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item!);
    void run(() => reorderCategories(next), "Ordem atualizada.");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
            <Tags className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold">Categorias de produtos</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Crie as categorias antes de cadastrar os produtos. Elas aparecem no menu da loja, na
              página inicial e no filtro do catálogo, nesta ordem.
            </p>
          </div>
        </div>
        <form
          className="mt-5 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nova categoria. Ex.: Óculos de Sol"
            maxLength={60}
            aria-label="Nome da nova categoria"
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            <Plus className="mr-1 size-4" /> Adicionar
          </Button>
        </form>
      </section>

      <section className="rounded-xl border bg-card shadow-sm">
        {list.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nenhuma categoria ainda. Adicione a primeira acima.
          </p>
        ) : (
          <ul className="divide-y">
            {list.map((category, index) => {
              const total = counts.data?.get(category.name.trim().toLowerCase()) ?? 0;
              const isEditing = editing?.id === category.id;
              return (
                <li key={category.id} className="flex items-center gap-2 px-4 py-3">
                  <div className="flex flex-col">
                    <button
                      type="button"
                      aria-label={`Subir ${category.name}`}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Descer ${category.name}`}
                      disabled={busy || index === list.length - 1}
                      onClick={() => move(index, 1)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                  {isEditing ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveEdit();
                      }}
                    >
                      <Input
                        autoFocus
                        value={editing.name}
                        maxLength={60}
                        onChange={(e) => setEditing({ id: category.id, name: e.target.value })}
                        aria-label="Novo nome da categoria"
                      />
                      <Button type="submit" size="icon" disabled={busy} aria-label="Salvar nome">
                        {busy ? (
                          <LoaderCircle className="size-4 animate-spin" />
                        ) : (
                          <Check className="size-4" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        onClick={() => setEditing(null)}
                        aria-label="Cancelar"
                      >
                        <X className="size-4" />
                      </Button>
                    </form>
                  ) : (
                    <>
                      <span className="flex-1 font-medium">{category.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {total === 1 ? "1 produto" : `${total} produtos`}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setEditing({ id: category.id, name: category.name })}
                        aria-label={`Renomear ${category.name}`}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={busy || total > 0}
                        title={
                          total > 0 ? "Mude os produtos de categoria antes de excluir" : undefined
                        }
                        onClick={() => {
                          if (window.confirm(`Excluir a categoria “${category.name}”?`))
                            void run(() => deleteCategory(category.id), "Categoria excluída.");
                        }}
                        aria-label={`Excluir ${category.name}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
