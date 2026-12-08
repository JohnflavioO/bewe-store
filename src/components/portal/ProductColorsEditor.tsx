import { Plus, Trash2 } from "lucide-react";
import { COLOR_PRESETS } from "@/lib/productColors";
import type { ProductColor } from "@/services/catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Cadastro das cores de um produto (como em lojas de óculos): liga/desliga a escolha,
 * lista de cores com nome, tom, disponibilidade e foto da galeria que aparece ao escolher.
 */
export function ProductColorsEditor({
  enabled,
  colors,
  galleryImages,
  onChange,
}: {
  enabled: boolean;
  colors: ProductColor[];
  /** Fotos já salvas do produto (as novas só ficam disponíveis depois de salvar). */
  galleryImages: string[];
  onChange: (next: { enabled: boolean; colors: ProductColor[] }) => void;
}) {
  const set = (index: number, patch: Partial<ProductColor>) =>
    onChange({
      enabled,
      colors: colors.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    });
  const used = new Set(colors.map((c) => c.name.toLocaleLowerCase("pt-BR")));
  const suggestions = COLOR_PRESETS.filter((p) => !used.has(p.name.toLocaleLowerCase("pt-BR")));

  return (
    <fieldset className="space-y-4 rounded-lg border p-4 md:col-span-2">
      <legend className="px-1 text-sm font-semibold">Cores do produto</legend>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={enabled}
          onChange={(e) => onChange({ enabled: e.target.checked, colors })}
        />
        <span>
          <span className="font-medium">Ativar escolha de cor na loja</span>
          <span className="block text-xs text-muted-foreground">
            O cliente escolhe a cor antes de comprar, e a cor aparece no pedido. O estoque continua
            sendo o total do produto; marque &quot;esgotada&quot; na cor que acabou.
          </span>
        </span>
      </label>

      {enabled && (
        <>
          {colors.length > 0 && (
            <ul className="space-y-3">
              {colors.map((color, index) => (
                <li
                  key={index}
                  className="grid gap-3 rounded-md border bg-background p-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-center"
                >
                  <input
                    type="color"
                    aria-label={`Tom da cor ${color.name || index + 1}`}
                    value={color.hex}
                    onChange={(e) => set(index, { hex: e.target.value })}
                    className="h-10 w-14 cursor-pointer rounded border bg-transparent p-1"
                  />
                  <Input
                    aria-label="Nome da cor"
                    placeholder="Nome (ex.: Tartaruga)"
                    maxLength={40}
                    value={color.name}
                    onChange={(e) => set(index, { name: e.target.value })}
                  />
                  <select
                    aria-label={`Foto da cor ${color.name || index + 1}`}
                    value={color.image ?? ""}
                    onChange={(e) => set(index, { image: e.target.value || null })}
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">Sem foto própria</option>
                    {galleryImages.map((url, i) => (
                      <option key={url} value={url}>
                        Foto {i + 1} da galeria
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={!color.available}
                      onChange={(e) => set(index, { available: !e.target.checked })}
                    />
                    Esgotada
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover a cor ${color.name || index + 1}`}
                    onClick={() =>
                      onChange({ enabled, colors: colors.filter((_, i) => i !== index) })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={colors.length >= 20}
              onClick={() =>
                onChange({
                  enabled,
                  colors: [...colors, { name: "", hex: "#111111", available: true, image: null }],
                })
              }
            >
              <Plus className="mr-1 size-4" /> Adicionar cor
            </Button>
            {suggestions.length > 0 && colors.length < 20 && (
              <span className="text-xs text-muted-foreground">Sugestões:</span>
            )}
            {colors.length < 20 &&
              suggestions.slice(0, 8).map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    onChange({
                      enabled,
                      colors: [...colors, { ...preset, available: true, image: null }],
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:bg-muted"
                >
                  <span
                    aria-hidden="true"
                    className="size-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: preset.hex }}
                  />
                  {preset.name}
                </button>
              ))}
          </div>
          {galleryImages.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Para ligar uma foto a cada cor, salve o produto com as fotos e depois edite as cores.
            </p>
          )}
        </>
      )}
    </fieldset>
  );
}
