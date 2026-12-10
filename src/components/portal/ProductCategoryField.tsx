import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import {
  CATEGORIES_KEY,
  createCategory,
  listCategories,
  validateCategoryName,
} from "@/services/productCategories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const NEW = "__nova__";

/**
 * Campo de categoria do produto: escolhe uma categoria cadastrada ou cria uma na hora.
 * Sem o cadastro de categorias no banco, volta ao campo livre com sugestões.
 */
export function ProductCategoryField({
  value,
  onChange,
  suggestions,
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
}) {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const q = useQuery({ queryKey: CATEGORIES_KEY, queryFn: listCategories, retry: false });

  if (q.data === null || q.isError)
    return (
      <>
        <Input
          id="product-category"
          list="product-category-options"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ex.: Óculos de Sol"
          maxLength={60}
        />
        <datalist id="product-category-options">
          {suggestions.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
      </>
    );

  const list = q.data ?? [];
  // Produto antigo com categoria fora do cadastro continua aparecendo selecionado.
  const orphan =
    value.trim() && !list.some((c) => c.name.toLowerCase() === value.trim().toLowerCase())
      ? value.trim()
      : null;

  const save = async () => {
    const problem = validateCategoryName(draft, list);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const created = await createCategory(draft, list.length + 1);
      await qc.invalidateQueries({ queryKey: CATEGORIES_KEY });
      onChange(created.name);
      setCreating(false);
      setDraft("");
      toast.success(`Categoria “${created.name}” criada.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a categoria.");
    } finally {
      setSaving(false);
    }
  };

  if (creating)
    return (
      <div className="flex gap-2">
        <Input
          id="product-category"
          autoFocus
          value={draft}
          maxLength={60}
          placeholder="Nome da nova categoria"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            }
          }}
        />
        <Button
          type="button"
          size="icon"
          onClick={() => void save()}
          disabled={saving}
          aria-label="Criar categoria"
        >
          {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={() => setCreating(false)}
          aria-label="Cancelar nova categoria"
        >
          <X className="size-4" />
        </Button>
      </div>
    );

  return (
    <select
      id="product-category"
      value={orphan ?? value}
      disabled={q.isPending}
      onChange={(e) => (e.target.value === NEW ? setCreating(true) : onChange(e.target.value))}
      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <option value="">{q.isPending ? "Carregando…" : "Sem categoria"}</option>
      {orphan && <option value={orphan}>{orphan}</option>}
      {list.map((c) => (
        <option key={c.id} value={c.name}>
          {c.name}
        </option>
      ))}
      <option value={NEW}>+ Nova categoria…</option>
    </select>
  );
}
