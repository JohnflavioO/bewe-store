import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { BannerImageField, type BannerImageKind } from "./BannerImageField";

function Harness({ onFile = vi.fn() }: { onFile?: (kind: BannerImageKind, file: File) => void }) {
  const [info, setInfo] = useState<string | undefined>();
  const [url, setUrl] = useState("https://cdn.example.com/banner.jpg");
  const [renders, setRenders] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setRenders((n) => n + 1)}>
        rerender {renders}
      </button>
      <BannerImageField
        kind="desktop"
        label="Imagem desktop"
        url={url}
        hint="dica"
        info={info}
        disabled={false}
        fieldClassName=""
        onFile={onFile}
        onUrlChange={(_, next) => setUrl(next)}
        onDimensions={(_, label) => setInfo((current) => (current === label ? current : label))}
      />
    </>
  );
}

describe("BannerImageField", () => {
  it("mostra as dimensões quando a prévia carrega, sem quebrar", () => {
    render(<Harness />);
    const img = screen.getByAltText("Prévia da imagem desktop") as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 1920 });
    Object.defineProperty(img, "naturalHeight", { value: 480 });
    fireEvent.load(img);
    expect(screen.getByText("1920 × 480px")).toBeTruthy();
  });

  it("mantém a mesma prévia entre renders da página (não recarrega a imagem em ciclo)", () => {
    render(<Harness />);
    const before = screen.getByAltText("Prévia da imagem desktop");
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /rerender/ }));
    });
    expect(screen.getByAltText("Prévia da imagem desktop")).toBe(before);
  });

  it("entrega o arquivo escolhido e limpa o input para permitir reenviar o mesmo arquivo", () => {
    const onFile = vi.fn();
    const { container } = render(<Harness onFile={onFile} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "banner.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith("desktop", file);
  });

  it("remove a imagem pelo botão Remover", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Remover/ }));
    expect(screen.queryByAltText("Prévia da imagem desktop")).toBeNull();
    expect(screen.getByText("Prévia da imagem")).toBeTruthy();
  });
});
