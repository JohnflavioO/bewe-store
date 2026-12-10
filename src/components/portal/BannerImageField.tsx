import type { ChangeEvent, SyntheticEvent } from "react";
import { X } from "lucide-react";
import { BANNER_SIZES } from "@/lib/bannerSizes";
import { Button } from "@/components/ui/button";

export type BannerImageKind = "desktop" | "mobile";

type Props = {
  kind: BannerImageKind;
  label: string;
  url: string;
  hint: string;
  /** Texto das dimensões já identificadas (ex.: "1920 × 600px"). */
  info?: string | undefined;
  disabled: boolean;
  fieldClassName: string;
  onFile: (kind: BannerImageKind, file: File) => void;
  onUrlChange: (kind: BannerImageKind, url: string) => void;
  onDimensions: (kind: BannerImageKind, label: string) => void;
};

/**
 * Campo de imagem do banner (upload, prévia e URL manual).
 * Fica fora do componente da página para não ser recriado a cada render: antes, cada
 * atualização de estado desmontava a prévia, a imagem recarregava e disparava outro
 * onLoad, num ciclo que acabava derrubando a página.
 */
export function BannerImageField({
  kind,
  label,
  url,
  hint,
  info,
  disabled,
  fieldClassName,
  onFile,
  onUrlChange,
  onDimensions,
}: Props) {
  const frame = kind === "desktop" ? "aspect-[16/5]" : "mx-auto aspect-[4/5] max-w-[220px]";
  // Lê tudo do evento na hora: o React descarta currentTarget assim que o handler termina.
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file) onFile(kind, file);
  };
  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (naturalWidth && naturalHeight) onDimensions(kind, `${naturalWidth} × ${naturalHeight}px`);
  };
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">{label}</label>
      <div className="rounded-lg border border-dashed p-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="rounded-md bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary">
            {kind === "desktop"
              ? `Computador · ${BANNER_SIZES.desktop.width} × ${BANNER_SIZES.desktop.height}`
              : `Celular · ${BANNER_SIZES.mobile.width} × ${BANNER_SIZES.mobile.height}`}
          </span>
          <span className="text-[11px] text-muted-foreground">{info ?? "Aguardando imagem"}</span>
        </div>
        {url ? (
          <div className={`mb-3 overflow-hidden rounded-md bg-muted ${frame}`}>
            <img
              src={url}
              alt={`Prévia da imagem ${kind}`}
              onLoad={handleLoad}
              className="h-full w-full object-cover"
            />
          </div>
        ) : (
          <div
            className={`mb-3 flex items-center justify-center rounded-md bg-muted/60 text-sm text-muted-foreground ${frame}`}
          >
            Prévia da imagem
          </div>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          disabled={disabled}
          onChange={handleFile}
          className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-foreground file:px-3 file:py-2 file:text-background"
        />
        <p className="mt-2 text-xs text-muted-foreground">{hint}</p>
        {url && (
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-muted-foreground">{url}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => onUrlChange(kind, "")}>
              <X className="mr-1 size-3" />
              Remover
            </Button>
          </div>
        )}
      </div>
      <label className="block text-xs text-muted-foreground">
        Ou cole uma URL HTTPS existente
        <input
          className={fieldClassName}
          value={url}
          onChange={(event) => onUrlChange(kind, event.target.value)}
          placeholder="https://..."
        />
      </label>
    </div>
  );
}
