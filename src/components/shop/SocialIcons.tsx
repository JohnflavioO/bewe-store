import { Facebook, Instagram, MessageCircle, Music2, Phone, Pin, Youtube } from "lucide-react";
import type { SocialKey } from "@/lib/storeContact";

const ICONS = {
  instagram: Instagram,
  facebook: Facebook,
  tiktok: Music2,
  youtube: Youtube,
  pinterest: Pin,
} satisfies Record<SocialKey, unknown>;

export function SocialIcon({ network, className }: { network: SocialKey; className?: string }) {
  const Icon = ICONS[network];
  return <Icon className={className} aria-hidden="true" />;
}

/** Balão de conversa com o telefone dentro, o símbolo que todo mundo associa ao WhatsApp. */
export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <span
      className={`relative inline-grid place-items-center ${className ?? ""}`}
      aria-hidden="true"
    >
      <MessageCircle className="size-full" strokeWidth={2} />
      <Phone className="absolute size-[42%]" strokeWidth={2.4} />
    </span>
  );
}
