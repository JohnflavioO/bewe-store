import { useQuery } from "@tanstack/react-query";
import { formatWhatsapp, SOCIAL_NETWORKS, whatsappUrl } from "@/lib/storeContact";
import { fetchStoreContact, STORE_CONTACT_KEY } from "@/services/storeContact";
import { SocialIcon, WhatsAppIcon } from "@/components/shop/SocialIcons";
import { useStoreIdentity } from "@/services/storeIdentity";

/** Redes sociais e WhatsApp no rodapé (cadastrados no painel em "Redes e WhatsApp"). */
export function FooterSocial() {
  const store = useStoreIdentity();
  const contact = useQuery({
    queryKey: STORE_CONTACT_KEY,
    queryFn: fetchStoreContact,
    staleTime: 5 * 60_000,
  }).data;
  const networks = SOCIAL_NETWORKS.filter((n) => contact?.social[n.key]);
  if (!contact || (!networks.length && !contact.whatsapp)) return null;
  return (
    <div className="mt-6 space-y-3">
      {networks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {networks.map((n) => (
            <a
              key={n.key}
              href={contact.social[n.key]}
              target="_blank"
              rel="noreferrer"
              aria-label={`${store.name} no ${n.label}`}
              className="grid size-10 place-items-center rounded-full border border-graphite/15 bg-background text-graphite transition hover:border-brand hover:bg-brand hover:text-white"
            >
              <SocialIcon network={n.key} className="size-[18px]" />
            </a>
          ))}
        </div>
      )}
      {contact.whatsapp && (
        <a
          href={whatsappUrl(contact)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 text-sm font-semibold text-graphite transition hover:text-brand"
        >
          <WhatsAppIcon className="size-[18px] text-[#1da851]" />
          Atendimento: {formatWhatsapp(contact.whatsapp)}
        </a>
      )}
    </div>
  );
}
