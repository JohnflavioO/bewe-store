import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { whatsappUrl } from "@/lib/storeContact";
import { isWebchatHiddenPath } from "@/lib/webchatEmbed";
import { fetchStoreContact, STORE_CONTACT_KEY } from "@/services/storeContact";
import { WhatsAppIcon } from "@/components/shop/SocialIcons";

/** Balão fixo do WhatsApp para atendimento. Só aparece com número cadastrado e fora do painel. */
export function WhatsAppBubble() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const contact = useQuery({
    queryKey: STORE_CONTACT_KEY,
    queryFn: fetchStoreContact,
    staleTime: 5 * 60_000,
  });
  if (isWebchatHiddenPath(pathname) || !contact.data?.whatsapp) return null;
  const left = contact.data.whatsappPosition === "left";
  return (
    <a
      href={whatsappUrl(contact.data)}
      target="_blank"
      rel="noreferrer"
      aria-label="Fale conosco pelo WhatsApp"
      className={`group fixed bottom-5 z-40 flex items-center gap-2 sm:bottom-6 ${left ? "left-5 flex-row-reverse sm:left-6" : "right-5 sm:right-6"}`}
    >
      <span className="hidden rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-graphite opacity-0 shadow-md transition group-hover:opacity-100 sm:block">
        Fale conosco
      </span>
      <span className="grid size-14 place-items-center rounded-full bg-[#25D366] text-white shadow-lg ring-4 ring-white/70 transition group-hover:scale-105">
        <WhatsAppIcon className="size-7" />
      </span>
    </a>
  );
}
