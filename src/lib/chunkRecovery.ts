/**
 * Depois de um deploy novo, uma aba que ficou aberta ainda aponta para os arquivos antigos do
 * site; ao abrir outra tela, o navegador não acha o arquivo e a tela quebra. A saída é
 * recarregar a página uma vez para pegar a versão nova.
 *
 * A trava evita recarregar em looping: só recarrega se a última tentativa foi há mais de
 * 30 segundos. (Antes a trava nunca saía, e do segundo deploy em diante a aba caía no erro.)
 */
const KEY = "shopconect:recarga-por-versao";
const WINDOW_MS = 30_000;

/** O erro é de arquivo de outra versão do site? */
export function isStaleChunkError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk .* failed|Unable to preload CSS/i.test(
    text,
  );
}

/** Recarrega a página se não recarregou há pouco. Devolve true se vai recarregar. */
export function reloadForNewVersion(now = Date.now()): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
    if (now - last < WINDOW_MS) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    // Sem sessionStorage: recarrega mesmo assim (no pior caso, uma vez a mais).
  }
  window.location.reload();
  return true;
}
