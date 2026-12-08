import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  ZoomIn,
  Zap,
  Sun,
  Thermometer,
  Palette,
  Scale,
  Lightbulb,
  TrendingUp,
  BadgePercent,
  CheckCircle2,
  ShoppingCart,
  ArrowRight,
  ShoppingBag,
  Coins,
} from "lucide-react";
import { useLoyalty } from "@/hooks/useLoyalty";
import { LOYALTY_NAME, pointsForAmount } from "@/lib/loyalty";
import { toast } from "sonner";
import { SiteShell } from "@/components/shop/SiteShell";
import { ProductComparison } from "@/components/shop/ProductComparison";
import { PurchaseAssurances } from "@/components/shop/PurchaseAssurances";
import { ShippingEstimate } from "@/components/shop/ShippingEstimate";
import { trackAddToCart, trackViewItem } from "@/lib/analytics";
import { availabilityLabel, priceLabel, ProductImage } from "@/components/shop/ProductCard";
import { DemoBadge, EmptyState, ErrorState, LoadingState } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import { useCart } from "@/lib/cart";
import { canSell } from "@/lib/cart";
import { catalogService } from "@/services";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import { catalogSource } from "@/lib/api";
import { formatPrice, slugifyProductName } from "@/services/catalog";
import {
  getVolumeDiscountRule,
  quoteResellerVolume,
  volumeConditionsFor,
  type VolumeDiscountRule,
} from "@/services/volumeDiscounts";

const productQueryKey = (slug: string) => ["product", slug] as const;

/** Resolve o produto pelo slug legível (ou UUID antigo) e completa a galeria pelo Supabase. */
async function fetchProduct(slug: string) {
  // URLs antigas com UUID continuam funcionando. Slugs legíveis são resolvidos pelo nome público.
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
  const listing = isUuid ? null : await catalogService.list();
  const match = listing?.products.find((product) => slugifyProductName(product.name) === slug);
  const current = isUuid
    ? await catalogService.get(slug)
    : match
      ? await catalogService.get(match.slug)
      : { product: null, isDemo: listing?.isDemo ?? false };

  // O cadastro administrativo mantém a galeria no Supabase. Se a origem pública
  // configurada devolver só a imagem principal, tenta recuperar a galeria completa
  // do mesmo produto no Supabase, sem substituir preço, estoque ou outros dados públicos.
  if (current.product && current.product.images.length <= 1) {
    try {
      const supabaseCatalog = createSupabaseCatalog();
      let gallery: string[] = [];
      // SKU é a chave de correspondência estável entre o catálogo público e o cadastro.
      if (current.product.sku) {
        gallery = await supabaseCatalog.getPublishedImagesBySku(current.product.sku);
      }
      // Compatibilidade para produtos antigos sem SKU ou com SKU diferente entre origens.
      if (gallery.length <= current.product.images.length) {
        const supabaseProducts = await supabaseCatalog.listPublished();
        const normalizedSku = (value: string | null | undefined) =>
          (value ?? "").trim().toLocaleLowerCase("pt-BR");
        const normalizedName = (value: string) => slugifyProductName(value);
        const sameProduct = supabaseProducts.find(
          (product) =>
            (!!current.product?.sku &&
              normalizedSku(product.sku) === normalizedSku(current.product.sku)) ||
            normalizedName(product.name) === normalizedName(current.product?.name ?? ""),
        );
        if (sameProduct) {
          const directGallery = await supabaseCatalog.getProductImages(sameProduct.slug);
          if (directGallery.length > gallery.length) gallery = directGallery;
        }
      }
      if (gallery.length > current.product.images.length) {
        return { ...current, product: { ...current.product, images: gallery } };
      }
      console.warn(
        "[product-gallery] Galeria complementar não encontrada ou contém apenas uma imagem.",
        {
          sku: current.product.sku,
          productName: current.product.name,
          publicImageCount: current.product.images.length,
          supabaseImageCount: gallery.length,
        },
      );
    } catch (error) {
      console.error("[product-gallery] Falha ao recuperar galeria do Supabase:", error);
    }
  }
  return current;
}

const SITE_NAME = "Cinee";
const plainText = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
/** Corta no limite sem quebrar palavra ao meio. */
const clip = (value: string, max: number) => {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[ ,;:.]+$/, "") + "…";
};
/** JSON dentro de <script> não pode conter "<" literal (evita fechar a tag com conteúdo do cadastro). */
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

type ProductMeta = {
  name: string;
  description: string;
  image: string | null;
  sku: string | null;
  brand: string | null;
  price: number | null;
  currency: string;
  available: boolean;
};

export const Route = createFileRoute("/produto/$slug")({
  // Carrega no servidor para que Google e WhatsApp vejam nome, descrição e foto do produto.
  // Falhas aqui nunca quebram a página: o componente refaz a consulta no navegador.
  loader: async ({ params, context }): Promise<ProductMeta | null> => {
    try {
      const data = await context.queryClient.ensureQueryData({
        queryKey: productQueryKey(params.slug),
        queryFn: () => fetchProduct(params.slug),
      });
      const product = data.product;
      if (!product || data.isDemo) return null;
      return {
        name: product.name,
        description: clip(plainText(product.description), 160),
        image: product.images[0] ?? null,
        sku: product.sku,
        brand: product.brand,
        price: product.customerPrice,
        currency: product.currency ?? "BRL",
        available: canSell(product),
      };
    } catch {
      return null;
    }
  },
  head: ({ loaderData }) => {
    const meta = loaderData ?? null;
    const title = meta ? `${meta.name} | ${SITE_NAME}` : `Produto | ${SITE_NAME}`;
    const priceText = meta?.price != null ? formatPrice(meta.price, meta.currency) : null;
    const description = meta
      ? clip(
          [
            meta.description || `${meta.name} com envio do Brasil e nota fiscal.`,
            priceText ? `Por ${priceText}.` : "",
          ]
            .filter(Boolean)
            .join(" "),
          200,
        )
      : "Detalhes técnicos, disponibilidade e condições do produto.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:site_name", content: SITE_NAME },
        ...(meta?.image ? [{ property: "og:image", content: meta.image }] : []),
        ...(meta?.price != null
          ? [
              { property: "product:price:amount", content: meta.price.toFixed(2) },
              { property: "product:price:currency", content: meta.currency },
            ]
          : []),
        { name: "twitter:card", content: meta?.image ? "summary_large_image" : "summary" },
      ],
      scripts: meta
        ? [
            {
              type: "application/ld+json",
              children: safeJson({
                "@context": "https://schema.org",
                "@type": "Product",
                name: meta.name,
                ...(meta.description ? { description: meta.description } : {}),
                ...(meta.image ? { image: [meta.image] } : {}),
                ...(meta.sku ? { sku: meta.sku } : {}),
                ...(meta.brand ? { brand: { "@type": "Brand", name: meta.brand } } : {}),
                ...(meta.price != null
                  ? {
                      offers: {
                        "@type": "Offer",
                        price: meta.price.toFixed(2),
                        priceCurrency: meta.currency,
                        availability: meta.available
                          ? "https://schema.org/InStock"
                          : "https://schema.org/OutOfStock",
                        itemCondition: "https://schema.org/NewCondition",
                      },
                    }
                  : {}),
              }),
            },
          ]
        : [],
    };
  },
  component: ProductPage,
});

function ProductPage() {
  const { slug } = Route.useParams();
  const q = useQuery({ queryKey: productQueryKey(slug), queryFn: () => fetchProduct(slug) });
  const cart = useCart();
  const [resellerUserId, setResellerUserId] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [purchaseQty, setPurchaseQty] = useState(1);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  /** Posição inicial do toque, para trocar de foto deslizando o dedo. */
  const touchX = useRef<number | null>(null);
  const images = q.data?.product?.images?.filter(Boolean) ?? [];
  const activeImage = images[activeImageIndex] ?? images[0];
  useEffect(() => {
    setActiveImageIndex(0);
    setLightboxOpen(false);
    setPurchaseQty(1);
  }, [slug]);
  const viewed = q.data?.product && !q.data.isDemo ? q.data.product : null;
  useEffect(() => {
    if (viewed)
      trackViewItem(
        {
          id: viewed.slug,
          name: viewed.name,
          price: viewed.customerPrice,
          category: viewed.category,
          brand: viewed.brand,
        },
        viewed.currency ?? "BRL",
      );
  }, [viewed?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void import("@/lib/supabase").then(({ getSupabase, isSupabaseConfigured }) => {
      if (!active || !isSupabaseConfigured()) return;
      const supabase = getSupabase();
      void supabase.auth.getSession().then(({ data }) => {
        if (active) setResellerUserId(data.session?.user.id ?? null);
      });
      const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
        if (active) setResellerUserId(session?.user.id ?? null);
      });
      unsubscribe = () => listener.subscription.unsubscribe();
      if (!active) unsubscribe();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
      if (event.key === "ArrowRight")
        setActiveImageIndex((index) => (index + 1) % Math.max(images.length, 1));
      if (event.key === "ArrowLeft")
        setActiveImageIndex(
          (index) => (index - 1 + Math.max(images.length, 1)) % Math.max(images.length, 1),
        );
    };
    window.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [lightboxOpen, images.length]);
  const rp = useQuery({
    queryKey: ["reseller-price", resellerUserId, q.data?.product?.slug],
    enabled: !!resellerUserId && !!q.data?.product?.slug && catalogSource() === "supabase",
    retry: false,
    queryFn: async () => {
      const { getSupabase } = await import("@/lib/supabase");
      const sb = getSupabase();
      const { data: session } = await sb.auth.getSession();
      if (!session.session) return null;
      const { data: isReseller, error } = await sb.rpc("has_role", { _role: "revendedor" });
      if (error || isReseller !== true) return null;
      return (await import("@/services/supabaseCatalog"))
        .createSupabaseCatalog()
        .resellerPrice(q.data?.product?.slug ?? "");
    },
  });
  const isApprovedReseller = rp.data != null;
  // Programa de pontos: selo "Ganhe X pontos" para cliente final (revendedor não participa).
  const loyaltySettings = useLoyalty().data?.settings;
  const loyaltyEarn =
    !isApprovedReseller &&
    rp.fetchStatus !== "fetching" &&
    loyaltySettings?.enabled &&
    q.data?.product?.customerPrice != null
      ? pointsForAmount(
          Number(q.data?.product?.customerPrice) * purchaseQty,
          loyaltySettings.points_per_real,
        )
      : 0;
  const p = q.data?.product;
  const volumeRulesQuery = useQuery({
    queryKey: ["product-reseller-volume-discounts", resellerUserId, p?.slug],
    enabled: isApprovedReseller && !!p?.slug && catalogSource() === "supabase",
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { getSupabase } = await import("@/lib/supabase");
      const supabase = getSupabase();
      const fullRules = await supabase
        .from("reseller_volume_discount_rules")
        .select(
          "id,min_quantity,max_quantity,discount_type,discount_value,is_active,product_ids,badge_label,display_note,is_featured,sort_order,quantity_discounts",
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("min_quantity", { ascending: true });
      const ruleResponse =
        fullRules.error &&
        /badge_label|display_note|is_featured|sort_order|column .* does not exist|schema cache/i.test(
          fullRules.error.message,
        )
          ? await supabase
              .from("reseller_volume_discount_rules")
              .select(
                "id,min_quantity,max_quantity,discount_type,discount_value,is_active,product_ids",
              )
              .eq("is_active", true)
              .order("min_quantity", { ascending: true })
          : fullRules;
      if (ruleResponse.error) throw ruleResponse.error;
      return (ruleResponse.data ?? []) as VolumeDiscountRule[];
    },
  });
  const volumeRules = (volumeRulesQuery.data ?? [])
    .filter((rule) => (rule.product_ids ?? []).includes(p?.slug ?? ""))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.min_quantity - b.min_quantity);
  const activeVolumeRule = isApprovedReseller
    ? getVolumeDiscountRule(purchaseQty, volumeRules, p?.slug)
    : null;
  // Mesmo cálculo do catálogo, do carrinho e do pedido: % sobre o preço final, com teto no preço de revenda.
  const volumeQuote =
    isApprovedReseller && rp.data != null && p
      ? quoteResellerVolume(
          { slug: p.slug, resellerPrice: Number(rp.data), customerPrice: p.customerPrice ?? null },
          purchaseQty,
          volumeRules,
        )
      : null;
  // Condições legíveis: a regra por unidade (2ª a 4ª) vira uma condição só, ao lado das faixas 5–9 e 10+.
  const volumeConditions = p
    ? volumeConditionsFor(volumeRules, p.slug, (value) => formatPrice(value, p.currency))
    : [];
  const activeCondition =
    volumeConditions.find((condition) => condition.ruleId === activeVolumeRule?.id) ?? null;
  const nextCondition =
    volumeConditions.find(
      (condition) => condition.from > purchaseQty && condition.ruleId !== activeCondition?.ruleId,
    ) ?? null;
  const relatedQuery = useQuery({
    queryKey: ["related-products", p?.slug, p?.category, p?.brand],
    enabled: !!p,
    staleTime: 60_000,
    queryFn: async () => {
      const listing = await catalogService.list();
      const products = listing.products.filter((item) => item.slug !== p?.slug);
      const sameCategory = products.filter(
        (item) =>
          item.category?.toLocaleLowerCase("pt-BR") === p?.category?.toLocaleLowerCase("pt-BR"),
      );
      const sameBrand = products.filter(
        (item) =>
          item.brand &&
          item.brand.toLocaleLowerCase("pt-BR") === p?.brand?.toLocaleLowerCase("pt-BR"),
      );
      const ranked = [...sameCategory, ...sameBrand, ...products].filter(
        (item, index, all) => all.findIndex((candidate) => candidate.slug === item.slug) === index,
      );
      return { products: ranked.slice(0, 4), isDemo: listing.isDemo };
    },
  });
  // Destaques usam primeiro especificações cadastradas; a descrição só é usada quando
  // o valor aparece junto de um rótulo/contexto técnico explícito.
  const highlights = (() => {
    if (!p) return [];
    const result: { label: string; value: string; icon: typeof Zap }[] = [];
    const add = (label: string, value: string | undefined, icon: typeof Zap) => {
      const clean = value?.trim();
      if (
        clean &&
        !/^(não informado|n\/a|-)$/i.test(clean) &&
        !result.some((item) => item.label === label)
      ) {
        result.push({ label, value: clean, icon });
      }
    };
    const specs = p.specs ?? [];
    const findSpec = (pattern: RegExp) => specs.find((item) => pattern.test(item.label))?.value;
    add("Potência", findSpec(/pot[eê]ncia nominal|pot[eê]ncia de sa[ií]da|pot[eê]ncia\b/i), Zap);
    add("Iluminância", findSpec(/ilumin[aâ]ncia|lux/i), Sun);
    add("Temperatura de cor", findSpec(/temperatura de cor|cct/i), Thermometer);
    add("Qualidade de cor", findSpec(/\bcri\b|\bra\b|\btlci\b|\bssi\b|tm.?30/i), Palette);
    add("Peso", findSpec(/peso|weight/i), Scale);
    add(
      "Tipo de iluminação",
      findSpec(/tipo de ilumina[cç][aã]o|fonte de luz|light source/i),
      Lightbulb,
    );

    const description = p.description ?? "";
    const addFromDescription = (label: string, pattern: RegExp, icon: typeof Zap) => {
      if (result.some((item) => item.label === label)) return;
      const match = description.match(pattern);
      if (match?.[1]) add(label, match[1].replace(/\s+/g, " ").trim(), icon);
    };
    addFromDescription(
      "Potência",
      /(?:pot[eê]ncia nominal|pot[eê]ncia de sa[ií]da)\s*(?:de|:|=)?\s*(\d+(?:[.,]\d+)?\s*(?:W|watts?)\b)/i,
      Zap,
    );
    addFromDescription(
      "Iluminância",
      /((?:at[eé]\s*)?\d[\d.,]*\s*lux\s*(?:a|at)\s*\d+(?:[.,]\d+)?\s*m\b[^.;]*)/i,
      Sun,
    );
    addFromDescription(
      "Temperatura de cor",
      /(?:faixa|intervalo|temperatura de cor)\s*(?:de)?\s*(\d[\d.,]*\s*(?:–|-|a)\s*\d[\d.,]*\s*K\b[^.;]*)/i,
      Thermometer,
    );
    const colorMetrics = [
      ["CRI", /\bCRI\s*[:=]?\s*\d{2,3}\+?\b/i],
      ["TLCI", /\bTLCI\s*[:=]?\s*\d{2,3}\+?\b/i],
      ["SSI", /\bSSI\s*[:=]?\s*\d{2,3}\s*\/\s*\d{2,3}\b/i],
      ["TM-30", /\bTM\s*[- ]?30\s*\d{2,3}\s*\/\s*\d{2,3}\b/i],
    ]
      .map(([label, pattern]) => {
        const match = description.match(pattern as RegExp);
        return match ? match[0].replace(/\s+/g, " ").trim() : null;
      })
      .filter(Boolean);
    if (!result.some((item) => item.label === "Qualidade de cor") && colorMetrics.length) {
      add("Qualidade de cor", colorMetrics.join(" · "), Palette);
    }
    addFromDescription(
      "Peso",
      /(?:peso(?: l[ií]quido)?|net weight|weight)\s*[:=]?\s*(\d+(?:[.,]\d+)?\s*(?:kg|g)\b)/i,
      Scale,
    );
    addFromDescription("Tipo de iluminação", /\b(LED|RGBWW|RGB|Bi-Color|bicolor)\b/i, Lightbulb);
    return result.slice(0, 6);
  })();

  return (
    <SiteShell>
      <div className="mx-auto max-w-7xl px-4 pb-28 pt-3 sm:py-12">
        <nav
          aria-label="Trilha"
          className="mb-3 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground sm:mb-6 sm:text-sm"
        >
          <Link to="/catalogo" className="transition hover:text-brand">
            Catálogo
          </Link>
          {p?.category && (
            <>
              <span>/</span>
              <Link
                to="/catalogo"
                search={{ categoria: p.category }}
                className="transition hover:text-brand"
              >
                {p.category}
              </Link>
            </>
          )}
          <span>/</span>
          <span className="min-w-0 truncate text-foreground">
            {p?.name ?? "Detalhes do produto"}
          </span>
        </nav>
        {q.isPending ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : !p ? (
          <EmptyState title="Produto não encontrado">
            <Link to="/catalogo" className="underline">
              Voltar ao catálogo
            </Link>
          </EmptyState>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(360px,.92fr)] lg:gap-x-12 lg:gap-y-0">
            <section className="min-w-0 lg:col-start-1 lg:row-start-1">
              <div className="group relative overflow-hidden rounded-2xl bg-white shadow-[0_12px_36px_-28px_rgba(15,23,42,.35)]">
                <button
                  type="button"
                  onClick={() => activeImage && setLightboxOpen(true)}
                  onTouchStart={(event) => {
                    touchX.current = event.touches[0]?.clientX ?? null;
                  }}
                  onTouchEnd={(event) => {
                    const start = touchX.current;
                    const end = event.changedTouches[0]?.clientX;
                    touchX.current = null;
                    if (
                      start == null ||
                      end == null ||
                      images.length < 2 ||
                      Math.abs(end - start) < 40
                    )
                      return;
                    event.preventDefault();
                    setActiveImageIndex(
                      (i) => (i + (end < start ? 1 : -1) + images.length) % images.length,
                    );
                  }}
                  className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-gradient-to-br from-white via-white to-slate-50 p-5 sm:p-10"
                  aria-label="Ampliar imagem do produto"
                  disabled={!activeImage}
                >
                  {activeImage ? (
                    <ProductImage
                      src={activeImage}
                      alt={p.name}
                      className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.025]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                      Imagem indisponível
                    </div>
                  )}
                  <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition group-hover:bg-white">
                    <ZoomIn className="h-4 w-4" />{" "}
                    <span className="hidden sm:inline">Ampliar imagem</span>
                  </span>
                  {images.length > 1 && (
                    <span className="absolute left-4 top-4 rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-white">
                      {activeImageIndex + 1} / {images.length}
                    </span>
                  )}
                </button>
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveImageIndex((i) => (i - 1 + images.length) % images.length)
                      }
                      aria-label="Imagem anterior"
                      className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-white/95 text-slate-800 shadow-md transition hover:scale-105 hover:bg-white"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveImageIndex((i) => (i + 1) % images.length)}
                      aria-label="Próxima imagem"
                      className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-white/95 text-slate-800 shadow-md transition hover:scale-105 hover:bg-white"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>
              {images.length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 hidden items-center justify-between gap-3 sm:flex">
                    <p className="text-sm font-semibold text-foreground">Galeria do produto</p>
                    <p className="text-xs text-muted-foreground">
                      {images.length} {images.length === 1 ? "imagem" : "imagens"}
                    </p>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-2">
                    {images.map((src, index) => (
                      <button
                        key={src + index}
                        type="button"
                        onClick={() => setActiveImageIndex(index)}
                        aria-label={`Ver imagem ${index + 1}`}
                        aria-pressed={activeImageIndex === index}
                        className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl sm:h-24 sm:w-24 sm:rounded-2xl bg-muted/35 p-1 transition sm:h-24 sm:w-24 ${activeImageIndex === index ? "ring-2 ring-brand ring-offset-2 ring-offset-background" : "opacity-75 hover:opacity-100"}`}
                      >
                        <ProductImage
                          src={src}
                          alt={`${p.name} — imagem ${index + 1}`}
                          className="h-full w-full rounded-lg object-contain"
                        />
                        {activeImageIndex === index && (
                          <span className="absolute inset-x-1 bottom-1 h-0.5 rounded-full bg-brand" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-4 hidden flex-wrap items-center gap-x-5 gap-y-2 px-1 py-2 text-xs text-muted-foreground sm:flex">
                <span className="inline-flex items-center gap-2">
                  <Maximize2 className="h-4 w-4 text-brand" /> Imagens ampliáveis
                </span>
                <span>Fotos do produto e detalhes visuais</span>
              </div>
            </section>
            <section
              aria-label="Detalhes do produto"
              className="order-last min-w-0 lg:order-none lg:col-start-1 lg:row-start-2"
            >
              <section className="rounded-2xl bg-card/60 p-4 sm:p-6 lg:mt-6">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
                    <Maximize2 className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                      Conheça o equipamento
                    </p>
                    <h2 className="mt-1 text-xl font-bold">Descrição do produto</h2>
                  </div>
                </div>
                <div className="mt-5 space-y-4 text-sm leading-7 text-foreground/80">
                  {(
                    p.description ||
                    "Consulte nossa equipe para mais informações sobre este produto."
                  )
                    .split(/(?<=[.!?])\s+/)
                    .slice(0, 2)
                    .join(" ")
                    .split(/\n\s*\n/)
                    .map((paragraph, index) =>
                      paragraph.trim() ? (
                        <p key={index} className="whitespace-pre-line">
                          {paragraph.trim()}
                        </p>
                      ) : null,
                    )}
                </div>
              </section>

              {highlights.length > 0 && (
                <section
                  className="mt-6 rounded-2xl bg-card/60 p-4 sm:p-6"
                  aria-label="Principais características"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/10 text-brand">
                      <Zap className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.15em] text-brand">
                        Resumo técnico
                      </p>
                      <h2 className="mt-1 text-lg font-bold">Principais características</h2>
                    </div>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3">
                    {highlights.map(({ label, value, icon: Icon }) => (
                      <div key={label} className="min-w-0 rounded-xl bg-muted/45 p-3.5">
                        <dt className="flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-brand" />
                          {label}
                        </dt>
                        <dd className="mt-1 break-words text-sm font-semibold leading-5 text-foreground">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-xs leading-5 text-muted-foreground">
                    Resumo baseado nas especificações cadastradas e nos dados explicitamente
                    identificados na descrição.
                  </p>
                </section>
              )}
            </section>
            <div className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <div className="rounded-2xl bg-transparent p-0 sm:p-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {p.category} {q.data?.isDemo && <DemoBadge />}
                </div>
                <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:mt-3 sm:text-4xl">
                  {p.name}
                </h1>
                {(p.brand || p.sku) && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[p.brand, p.sku && `SKU ${p.sku}`].filter(Boolean).join(" · ")}
                  </p>
                )}
                <div className="mt-5 border-b border-border/70 pb-5 pt-3">
                  {isApprovedReseller ? (
                    <>
                      <p className="text-xs font-semibold uppercase tracking-wider text-brand">
                        Seu preço de revenda
                      </p>
                      <p className="mt-1 font-display text-4xl font-bold text-foreground">
                        {formatPrice(rp.data as number, p.currency)}
                      </p>
                      {p.customerPrice != null && (
                        <>
                          <p className="mt-2 text-sm text-muted-foreground">
                            Preço para cliente final: {formatPrice(p.customerPrice, p.currency)}
                          </p>
                          {p.customerPrice > (rp.data as number) && (
                            <p className="mt-2 inline-flex items-center rounded-full bg-brand/10 px-3 py-1 text-sm font-semibold text-brand">
                              {Math.round(
                                ((p.customerPrice - (rp.data as number)) / p.customerPrice) * 100,
                              )}
                              % de desconto sobre o preço final
                            </p>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Preço para cliente final
                      </p>
                      <p className="mt-1 font-display text-4xl font-bold text-foreground">
                        {priceLabel(p)}
                      </p>
                      {loyaltyEarn > 0 && (
                        <Link
                          to="/meus-pontos"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-sm font-semibold text-brand hover:bg-orange-100"
                        >
                          <Coins className="size-4" />
                          Ganhe {loyaltyEarn.toLocaleString("pt-BR")} pontos no {LOYALTY_NAME}
                        </Link>
                      )}
                    </>
                  )}
                </div>
                {isApprovedReseller && !volumeRulesQuery.isPending && volumeRules.length > 0 && (
                  <section
                    className="mt-4 rounded-2xl bg-white p-3 shadow-[0_10px_30px_-26px_rgba(15,23,42,.45)] ring-1 ring-black/5 sm:p-3.5"
                    aria-label="Desconto progressivo para revendedores"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5">
                      <TrendingUp className="size-4 shrink-0 text-brand" strokeWidth={2.4} />
                      <h2 className="text-sm font-bold tracking-tight text-foreground">
                        Desconto progressivo
                      </h2>
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-brand">
                        Revendedor
                      </span>
                      <span className="ml-auto text-[11px] text-muted-foreground">
                        Toque numa faixa para aplicar
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
                      {volumeConditions.map((condition) => {
                        const applies = condition.ruleId === activeCondition?.ruleId;
                        const unavailable = p.stock != null && p.stock < condition.from;
                        return (
                          <button
                            key={condition.key}
                            type="button"
                            disabled={unavailable}
                            onClick={() => setPurchaseQty(condition.from)}
                            aria-pressed={applies}
                            className={`flex min-h-[64px] w-full flex-col justify-center rounded-xl px-3 py-2 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                              applies
                                ? "border-2 border-[#171717] bg-[#f7f7f5] shadow-[0_5px_18px_-14px_rgba(0,0,0,.5)]"
                                : "border border-transparent bg-[#f5f5f4] hover:bg-[#eeedeb]"
                            }`}
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-muted-foreground">
                                {condition.title}
                              </span>
                              {applies && (
                                <CheckCircle2
                                  className="size-3.5 shrink-0 text-[#171717]"
                                  strokeWidth={2.6}
                                />
                              )}
                            </span>
                            <span className="mt-0.5 text-sm font-extrabold leading-5 text-foreground sm:text-[15px]">
                              {condition.value}
                            </span>
                            {condition.detail && (
                              <span className="mt-0.5 text-[10px] leading-4 text-muted-foreground">
                                {condition.detail}
                              </span>
                            )}
                            {unavailable && (
                              <span className="text-[10px] font-medium text-muted-foreground">
                                Estoque insuficiente
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 px-0.5 text-[11px] leading-4 text-muted-foreground">
                      <BadgePercent className="size-3.5 shrink-0 text-brand" />
                      {activeCondition ? (
                        <span>
                          <strong className="text-foreground">
                            Aplicado: {activeCondition.title}
                          </strong>{" "}
                          · {activeCondition.value}
                          {nextCondition
                            ? ` · com ${nextCondition.from - purchaseQty} ${nextCondition.from - purchaseQty === 1 ? "unidade a mais" : "unidades a mais"} vale ${nextCondition.title} (${nextCondition.value})`
                            : ""}
                        </span>
                      ) : nextCondition ? (
                        <span>
                          {nextCondition.from - purchaseQty === 1
                            ? "Falta 1 unidade"
                            : `Faltam ${nextCondition.from - purchaseQty} unidades`}{" "}
                          para {nextCondition.title}: {nextCondition.value}.
                        </span>
                      ) : (
                        <span>Nesta quantidade vale o preço de revenda.</span>
                      )}
                    </p>
                  </section>
                )}
                {p.customerPrice == null && (
                  <p className="text-sm text-muted-foreground">
                    O preço para seu perfil será informado pela plataforma após login.
                  </p>
                )}
                <p className="mt-4 text-sm font-medium">{availabilityLabel(p)}</p>
                {p.stock == null && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Estoque a confirmar — venda indisponível no momento
                  </p>
                )}
                {p.stock != null && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {p.stock <= 0
                      ? "Sem estoque no momento"
                      : `${p.stock} ${p.stock === 1 ? "unidade disponível" : "unidades disponíveis"}`}
                  </p>
                )}
                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="w-full sm:w-32">
                    <label htmlFor="product-quantity" className="mb-1.5 block text-sm font-medium">
                      Quantidade
                    </label>
                    <div className="flex h-12 items-center overflow-hidden rounded-xl bg-muted/55 ring-1 ring-inset ring-border/70">
                      <button
                        type="button"
                        aria-label="Diminuir quantidade"
                        disabled={purchaseQty <= 1}
                        onClick={() => setPurchaseQty((qty) => Math.max(1, qty - 1))}
                        className="h-full w-10 text-lg font-medium hover:bg-muted disabled:opacity-40"
                      >
                        −
                      </button>
                      <input
                        id="product-quantity"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={p.stock ?? undefined}
                        step={1}
                        value={purchaseQty}
                        onChange={(event) => {
                          const parsed = Number.parseInt(event.target.value, 10);
                          if (!Number.isFinite(parsed)) {
                            setPurchaseQty(1);
                            return;
                          }
                          setPurchaseQty(Math.max(1, Math.min(p.stock ?? 999, parsed)));
                        }}
                        className="h-full min-w-0 w-full bg-transparent text-center font-semibold outline-none"
                        aria-describedby="product-quantity-help"
                      />
                      <button
                        type="button"
                        aria-label="Aumentar quantidade"
                        disabled={p.stock == null || purchaseQty >= p.stock}
                        onClick={() => setPurchaseQty((qty) => Math.min(p.stock ?? qty, qty + 1))}
                        className="h-full w-10 text-lg font-medium hover:bg-muted disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    <p id="product-quantity-help" className="mt-1 text-xs text-muted-foreground">
                      {p.stock != null ? `Máximo: ${p.stock}` : "Estoque a confirmar"}
                    </p>
                  </div>
                  <Button
                    className="h-12 min-h-12 w-full min-w-0 flex-1 whitespace-normal rounded-xl px-4 text-center text-sm font-bold leading-tight shadow-sm transition-all hover:-translate-y-0.5 sm:mt-[1.625rem] bg-graphite text-graphite-foreground hover:bg-brand hover:text-brand-foreground sm:text-base"
                    size="lg"
                    disabled={
                      !canSell(p) || purchaseQty < 1 || (p.stock != null && purchaseQty > p.stock)
                    }
                    onClick={() => {
                      if (
                        cart.add({
                          slug: p.slug,
                          name: p.name,
                          image: p.images[0] ?? null,
                          maxQty: p.stock,
                          qty: purchaseQty,
                        })
                      ) {
                        toast.success(
                          `${purchaseQty} ${purchaseQty === 1 ? "unidade adicionada" : "unidades adicionadas"} ao carrinho`,
                        );
                        trackAddToCart(
                          {
                            id: p.slug,
                            name: p.name,
                            price: p.customerPrice,
                            quantity: purchaseQty,
                            category: p.category,
                            brand: p.brand,
                          },
                          p.currency ?? "BRL",
                        );
                      } else
                        toast.error("A quantidade solicitada ultrapassa o estoque disponível.");
                    }}
                  >
                    {!canSell(p) ? (
                      "Indisponível"
                    ) : (
                      <>
                        <ShoppingCart className="mr-2 size-4" />
                        Adicionar ao carrinho
                        <ArrowRight className="ml-2 size-4" />
                      </>
                    )}
                  </Button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <Button
                    asChild
                    variant="outline"
                    className="h-10 min-w-0 rounded-xl border-border/70 bg-muted/35 text-xs font-semibold hover:bg-muted/70 sm:text-sm"
                  >
                    <Link to="/carrinho">
                      <ShoppingBag className="mr-1.5 size-3.5" />
                      Carrinho
                    </Link>
                  </Button>
                  <Button
                    asChild
                    className="h-10 min-w-0 rounded-xl bg-brand text-xs font-semibold text-brand-foreground hover:bg-brand/90 sm:text-sm"
                  >
                    <Link to="/checkout">
                      Finalizar compra
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Link>
                  </Button>
                </div>
                {isApprovedReseller &&
                  volumeRules.length > 0 &&
                  rp.data != null &&
                  purchaseQty > 1 &&
                  volumeQuote && (
                    <div className="mt-3 rounded-2xl bg-[#f4f3f0] p-3.5">
                      {(() => {
                        const plainTotal = Number(rp.data) * purchaseQty;
                        const progressive = Math.max(
                          0,
                          Math.round((plainTotal - volumeQuote.totalAfterDiscount) * 100) / 100,
                        );
                        const customerTotal =
                          p.customerPrice != null ? Number(p.customerPrice) * purchaseQty : null;
                        const savings =
                          customerTotal != null
                            ? Math.max(
                                0,
                                Math.round((customerTotal - volumeQuote.totalAfterDiscount) * 100) /
                                  100,
                              )
                            : progressive;
                        return (
                          <>
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                                Resumo da quantidade
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${activeCondition && progressive > 0 ? "bg-[#27734b] text-white" : "bg-white text-muted-foreground"}`}
                              >
                                {activeCondition && progressive > 0
                                  ? `Desconto ${activeCondition.title}`
                                  : "Preço de revenda"}
                              </span>
                            </div>
                            {activeCondition && progressive > 0 && (
                              <p className="mb-3 rounded-lg bg-white px-3 py-2 text-xs leading-5 text-foreground">
                                <strong>{activeCondition.value}</strong>
                                {activeCondition.detail ? ` · ${activeCondition.detail}` : ""}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm text-muted-foreground">
                                Preço médio por unidade
                              </span>
                              <strong className="text-base font-extrabold text-foreground">
                                {formatPrice(volumeQuote.discountedUnitPrice, p.currency)}
                              </strong>
                            </div>
                            {progressive > 0 && (
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm text-muted-foreground">
                                  Desconto aplicado
                                </span>
                                <strong className="text-sm font-bold text-[#27734b]">
                                  −{formatPrice(progressive, p.currency)}
                                </strong>
                              </div>
                            )}
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-3">
                              <span className="text-sm font-semibold text-foreground">
                                Total de {purchaseQty} unidades
                              </span>
                              <strong className="text-lg font-extrabold text-foreground">
                                {formatPrice(volumeQuote.totalAfterDiscount, p.currency)}
                              </strong>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm text-muted-foreground">
                                {customerTotal != null
                                  ? "Economia sobre o preço de cliente final"
                                  : "Economia total"}
                              </span>
                              <strong className="text-base font-extrabold text-[#27734b]">
                                {formatPrice(savings, p.currency)}
                              </strong>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}
                {canSell(p) && <ShippingEstimate productId={p.slug} qty={purchaseQty} />}
                <PurchaseAssurances />
                <div className="mt-3">
                  <ProductComparison product={p} />
                </div>
              </div>
            </div>
          </div>
        )}
        {p && (relatedQuery.data?.products.length ?? 0) > 0 && (
          <section
            className="mt-12 border-t border-border/70 pt-9 sm:mt-16 sm:pt-12"
            aria-labelledby="related-products-heading"
          >
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                  Continue explorando
                </p>
                <h2
                  id="related-products-heading"
                  className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl"
                >
                  Produtos relacionados
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Outras opções que podem combinar com seu projeto.
                </p>
              </div>
              <Link
                to="/catalogo"
                className="hidden shrink-0 text-sm font-semibold text-foreground transition hover:text-brand sm:inline-flex"
              >
                Ver catálogo{" "}
                <span aria-hidden="true" className="ml-1">
                  →
                </span>
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">
              {(relatedQuery.data?.products ?? []).map((item) => (
                <Link
                  key={item.slug}
                  to="/produto/$slug"
                  params={{ slug: slugifyProductName(item.name) }}
                  className="group min-w-0 overflow-hidden rounded-2xl bg-card transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-white p-3 sm:p-4">
                    <ProductImage
                      src={item.images[0]}
                      alt={item.name}
                      className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  </div>
                  <div className="p-3 sm:p-4">
                    <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-foreground">
                      {item.name}
                    </p>
                    <p className="mt-2 text-base font-bold">{priceLabel(item)}</p>
                    <span className="mt-3 inline-flex items-center text-xs font-semibold text-muted-foreground group-hover:text-brand">
                      Ver produto{" "}
                      <span aria-hidden="true" className="ml-1">
                        →
                      </span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
        {lightboxOpen && activeImage && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-3 backdrop-blur-sm sm:p-8"
            role="dialog"
            aria-modal="true"
            aria-label={`Galeria de imagens de ${p?.name ?? "produto"}`}
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Fechar visualização"
              className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
            >
              <X className="h-6 w-6" />
            </button>
            <div className="absolute left-5 top-5 text-sm font-medium text-white/75">
              {p?.name}{" "}
              <span className="ml-2 text-white/50">
                {activeImageIndex + 1} / {images.length}
              </span>
            </div>
            {images.length > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setActiveImageIndex((i) => (i - 1 + images.length) % images.length);
                }}
                aria-label="Imagem anterior"
                className="absolute left-3 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:left-6"
              >
                <ChevronLeft className="h-7 w-7" />
              </button>
            )}
            <div
              className="flex h-full w-full max-w-6xl items-center justify-center"
              onClick={(event) => event.stopPropagation()}
            >
              <ProductImage
                src={activeImage}
                alt={p?.name ?? "Imagem do produto"}
                className="max-h-[82vh] w-full object-contain"
              />
            </div>
            {images.length > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setActiveImageIndex((i) => (i + 1) % images.length);
                }}
                aria-label="Próxima imagem"
                className="absolute right-3 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:right-6"
              >
                <ChevronRight className="h-7 w-7" />
              </button>
            )}
            {images.length > 1 && (
              <div className="absolute inset-x-0 bottom-3 flex justify-center gap-2 overflow-x-auto px-4">
                {images.map((src, index) => (
                  <button
                    key={src + index}
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setActiveImageIndex(index);
                    }}
                    aria-label={`Selecionar imagem ${index + 1}`}
                    className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 bg-white p-0.5 ${activeImageIndex === index ? "border-brand" : "border-white/25"}`}
                  >
                    <ProductImage src={src} alt="" className="h-full w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {p && !lightboxOpen && canSell(p) && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_-18px_rgba(0,0,0,.35)] backdrop-blur-md sm:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-muted-foreground">
                {purchaseQty} {purchaseQty === 1 ? "unidade" : "unidades"} · total estimado
              </p>
              <p className="truncate text-lg font-extrabold leading-tight">
                {isApprovedReseller && rp.data != null
                  ? formatPrice(
                      volumeQuote?.rule
                        ? volumeQuote.totalAfterDiscount
                        : Number(rp.data) * purchaseQty,
                      p.currency,
                    )
                  : p.customerPrice != null
                    ? formatPrice(Number(p.customerPrice) * purchaseQty, p.currency)
                    : "Preço sob consulta"}
              </p>
            </div>
            <Button
              className="h-12 shrink-0 rounded-xl bg-graphite px-5 text-graphite-foreground hover:bg-brand hover:text-brand-foreground"
              disabled={
                !canSell(p) || purchaseQty < 1 || (p.stock != null && purchaseQty > p.stock)
              }
              onClick={() => {
                if (
                  cart.add({
                    slug: p.slug,
                    name: p.name,
                    image: p.images[0] ?? null,
                    maxQty: p.stock,
                    qty: purchaseQty,
                  })
                ) {
                  toast.success(
                    `${purchaseQty} ${purchaseQty === 1 ? "unidade adicionada" : "unidades adicionadas"} ao carrinho`,
                  );
                  trackAddToCart(
                    {
                      id: p.slug,
                      name: p.name,
                      price: p.customerPrice,
                      quantity: purchaseQty,
                      category: p.category,
                      brand: p.brand,
                    },
                    p.currency ?? "BRL",
                  );
                } else toast.error("A quantidade solicitada ultrapassa o estoque disponível.");
              }}
            >
              Adicionar ao carrinho
            </Button>
          </div>
        </div>
      )}
    </SiteShell>
  );
}
