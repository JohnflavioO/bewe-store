import { useEffect } from "react";
import { currentStoreId } from "@/lib/currentStore";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { getSupabase } from "@/lib/supabase";
import { installWebchat, isWebchatHiddenPath, parseWebchatEmbed } from "@/lib/webchatEmbed";

/**
 * Carrega o webchat de atendimento (Tendidesk) configurado em Admin > Webchat.
 * O banco só devolve o código quando ele está ativo; fora isso, nada é carregado.
 * Não aparece no painel administrativo.
 */
export function StorefrontWebchat() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const hidden = isWebchatHiddenPath(pathname);
  const webchat = useQuery({
    queryKey: ["storefront-webchat"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_webchat")
        .select("embed_code")
        .eq("store_id", await currentStoreId())
        .maybeSingle();
      if (error) return null; // tabela ainda não criada ou sem permissão: segue sem chat
      return (data?.embed_code as string | undefined) ?? null;
    },
    enabled: !hidden && typeof window !== "undefined",
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  useEffect(() => {
    if (hidden || !webchat.data) return;
    const parsed = parseWebchatEmbed(webchat.data);
    if (parsed.errors.length) {
      console.warn("[webchat] código ignorado:", parsed.errors);
      return;
    }
    installWebchat(parsed);
  }, [hidden, webchat.data]);

  return null;
}
