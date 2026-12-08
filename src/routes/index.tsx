import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  AudioLines,
  Camera,
  Cable,
  Headphones,
  Lightbulb,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  Package,
} from "lucide-react";
import { useEffect, useState } from "react";
import { fetchHomeBanners } from "@/lib/homeBanners";
import { SiteShell } from "@/components/shop/SiteShell";
import { ProductCard } from "@/components/shop/ProductCard";
import { catalogService } from "@/services";
import { categoriesOf } from "@/services/catalog";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Bewê Acessórios | Acessórios para compor o seu estilo" },
      {
        name: "description",
        content: "Acessórios Bewê com compra segura e entrega para todo o Brasil.",
      },
      { property: "og:title", content: "Bewê Acessórios" },
      {
        property: "og:description",
        content: "Acessórios para compor o seu estilo, com entrega para todo o Brasil.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/bewe-compartilhar.png" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const categoryIcons = [Camera, AudioLines, Lightbulb, Package, Cable, Headphones];

type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  description: string | null;
  image_url: string;
  mobile_image_url: string | null;
  button_label: string;
  button_url: string;
  open_in_new_tab: boolean;
  sort_order: number;
  is_mini_banner: boolean;
  is_active: boolean;
};

function Index() {
  const [slideIndex, setSlideIndex] = useState(0);
  const heroSlides = useQuery({
    queryKey: ["homepage-hero-slides"],
    queryFn: async () => (await fetchHomeBanners()) as unknown as HeroSlide[],
    retry: false,
  });
  const allHomepageBanners = heroSlides.data ?? [];
  const slides = allHomepageBanners.filter((slide) => !slide.is_mini_banner);
  const miniBanner = allHomepageBanners.find(
    (slide) => slide.is_mini_banner && slide.is_active !== false,
  );
  const activeSlide = slides.length ? slides[Math.min(slideIndex, slides.length - 1)] : undefined;
  useEffect(() => {
    setSlideIndex(0);
  }, [slides.length]);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(
      () => setSlideIndex((index) => (index + 1) % slides.length),
      6000,
    );
    return () => window.clearInterval(timer);
  }, [slides.length]);
  const catalog = useQuery({ queryKey: ["catalog"], queryFn: catalogService.list });
  const products = catalog.data?.products ?? [];
  const categories = categoriesOf(products);
  const featured = products.slice(0, 8);

  return (
    <SiteShell>
      <section className="bg-white">
        <div className="border-b border-slate-200 bg-brand-soft text-graphite">
          <div className="mx-auto flex max-w-7xl items-center gap-x-6 overflow-x-auto whitespace-nowrap px-4 py-2 text-[11px] [scrollbar-width:none] [&>*]:shrink-0 sm:flex-wrap sm:gap-x-8 sm:gap-y-2 font-medium tracking-wide text-graphite/80 sm:justify-start">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-3.5 text-brand" /> Compra segura e atendimento
              especializado
            </span>
            <span className="hidden h-3 w-px bg-graphite/20 sm:block" />
            <span className="inline-flex items-center gap-2">
              <Truck className="size-3.5 text-brand" /> Enviamos para todo o Brasil
            </span>
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-4 pt-4 sm:pb-7 sm:pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
                Boas-vindas à Bewê
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-graphite sm:text-2xl">
                Acessórios para compor o seu estilo
              </h1>
            </div>
          </div>
          <nav
            aria-label="Departamentos"
            className="mb-4 -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0"
          >
            {categories.slice(0, 6).map((category) => (
              <Link
                key={category}
                to="/catalogo"
                search={{ categoria: category }}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand hover:bg-orange-50 hover:text-brand-strong"
              >
                {category}
              </Link>
            ))}
          </nav>
          <div className="relative isolate overflow-hidden rounded-xl border border-slate-200 bg-sand shadow-sm">
            {activeSlide ? (
              <>
                <picture>
                  {activeSlide.mobile_image_url && (
                    <source media="(max-width: 639px)" srcSet={activeSlide.mobile_image_url} />
                  )}
                  <img
                    src={activeSlide.image_url}
                    alt={activeSlide.title}
                    fetchPriority="high"
                    className="aspect-[6/5] w-full object-cover sm:aspect-[16/5] sm:max-h-[430px]"
                  />
                </picture>
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/65 via-black/20 to-transparent sm:from-black/55 sm:via-black/10" />
                <div className="absolute inset-x-0 bottom-0 flex max-w-[88%] flex-col justify-end p-5 sm:inset-y-0 sm:left-0 sm:right-auto sm:max-w-[48%] sm:p-10 lg:p-12">
                  {activeSlide.eyebrow && (
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-orange-300 sm:text-xs">
                      {activeSlide.eyebrow}
                    </p>
                  )}
                  <h2 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">
                    {activeSlide.title}
                  </h2>
                  {activeSlide.description && (
                    <p className="mt-2 max-w-md text-xs leading-5 text-white/85 sm:mt-3 sm:text-sm sm:leading-6">
                      {activeSlide.description}
                    </p>
                  )}
                  <div className="mt-4">
                    {activeSlide.button_url.startsWith("https://") ? (
                      <a
                        href={activeSlide.button_url}
                        target={activeSlide.open_in_new_tab ? "_blank" : undefined}
                        rel={activeSlide.open_in_new_tab ? "noreferrer" : undefined}
                        className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-strong sm:text-sm"
                      >
                        {activeSlide.button_label}
                        <ArrowRight className="size-4" />
                      </a>
                    ) : (
                      <Link
                        to={activeSlide.button_url as "/catalogo"}
                        {...(activeSlide.open_in_new_tab
                          ? { target: "_blank", rel: "noreferrer" }
                          : {})}
                        className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-strong sm:text-sm"
                      >
                        {activeSlide.button_label}
                        <ArrowRight className="size-4" />
                      </Link>
                    )}
                  </div>
                </div>
                {slides.length > 1 && (
                  <div className="absolute right-3 top-3 flex items-center gap-1.5 sm:right-4 sm:top-4">
                    <button
                      type="button"
                      aria-label="Banner anterior"
                      onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % slides.length)}
                      className="grid size-8 place-items-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur transition hover:bg-black/60"
                    >
                      <ChevronLeft className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Próximo banner"
                      onClick={() => setSlideIndex((i) => (i + 1) % slides.length)}
                      className="grid size-8 place-items-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur transition hover:bg-black/60"
                    >
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
                )}
                {slides.length > 1 && (
                  <div className="absolute bottom-3 right-4 flex gap-1.5">
                    {slides.map((slide, index) => (
                      <button
                        key={slide.id}
                        type="button"
                        aria-label={`Mostrar banner ${index + 1}`}
                        onClick={() => setSlideIndex(index)}
                        className={`h-1.5 rounded-full transition-all ${index === slideIndex ? "w-6 bg-brand" : "w-2 bg-white/70"}`}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="relative flex min-h-[176px] flex-col justify-center overflow-hidden bg-sand px-5 py-6 sm:min-h-[360px] sm:px-12 sm:py-10">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-16 top-1/2 hidden aspect-square w-[46%] max-w-[440px] -translate-y-1/2 place-items-center rounded-full bg-[#f3e8de] ring-1 ring-graphite/10 sm:grid"
                >
                  <img src="/bewe-logo.svg" alt="" className="w-1/2" />
                </div>
                <p className="relative text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
                  Bewê · Nova coleção
                </p>
                <h2 className="relative mt-3 max-w-xl text-2xl font-semibold leading-tight text-graphite sm:text-4xl">
                  Detalhes que fazem a diferença.
                </h2>
                <p className="relative mt-3 hidden max-w-lg text-sm leading-6 text-graphite/75 sm:block">
                  Conheça nossos acessórios e encontre a peça certa para cada momento.
                </p>
                <Link
                  to="/catalogo"
                  className="relative mt-5 inline-flex w-fit items-center gap-2 rounded-md bg-graphite px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-strong"
                >
                  Explorar produtos <ArrowRight className="size-4" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="bg-secondary">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:py-10">
          <div className="flex flex-wrap items-end justify-between gap-2 sm:gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
                Seleção Bewê
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:mt-2 sm:text-4xl">
                Produtos em destaque
              </h2>
              <p className="mt-2 hidden text-sm sm:block text-muted-foreground">
                Conheça as peças disponíveis na loja.
              </p>
            </div>
            <Link
              to="/catalogo"
              className="inline-flex items-center gap-2 text-sm font-semibold hover:text-brand-strong"
            >
              Explorar produtos <ArrowRight className="size-4" />
            </Link>
          </div>
          {catalog.isPending ? (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-8 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4 xl:gap-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="animate-pulse rounded-2xl bg-white p-3">
                  <div className="aspect-square rounded-xl bg-slate-200" />
                  <div className="mt-4 h-3 w-1/3 rounded bg-slate-200" />
                  <div className="mt-2 h-4 w-3/4 rounded bg-slate-200" />
                </div>
              ))}
            </div>
          ) : featured.length > 0 ? (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-8 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4 xl:gap-6">
              {featured.map((product) => (
                <ProductCard key={product.slug} product={product} />
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
              <Package className="mx-auto size-8 text-slate-400" />
              <p className="mt-3 font-semibold">Novidades em breve</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Estamos organizando os produtos para apresentar informações confiáveis.
              </p>
              <Link
                to="/catalogo"
                className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-strong"
              >
                Abrir catálogo <ArrowRight className="size-4" />
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="relative overflow-hidden bg-secondary py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-3xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand-strong">
                Universo Bewê
              </p>
              <h2 className="mt-2 text-3xl font-semibold leading-tight tracking-[-0.04em] text-graphite sm:text-4xl">
                Feito para acompanhar você.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600">
                Peças versáteis para o dia a dia, para presentear e para ocasiões especiais.
              </p>
            </div>
            <Link
              to="/catalogo"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:border-brand hover:text-brand-strong"
            >
              Explorar catálogo <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.25fr_0.9fr]">
            <Link
              to="/catalogo"
              className="group relative isolate flex min-h-[420px] overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg sm:min-h-[470px]"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_76%_46%,rgba(233,217,203,0.55),transparent_38%)]" />
              <div className="relative z-10 flex w-[52%] flex-col justify-between p-7 sm:p-10">
                <div>
                  <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
                    <span className="size-1.5 rounded-full bg-brand-strong" />
                    Novidades
                  </span>
                  <h3 className="mt-5 text-3xl font-semibold leading-tight tracking-[-0.04em] text-graphite sm:text-4xl">
                    Seu estilo.
                    <br />
                    Seus detalhes.
                  </h3>
                  <p className="mt-4 max-w-xs text-sm leading-6 text-slate-600">
                    Descubra as peças que acabaram de chegar e monte combinações do seu jeito.
                  </p>
                </div>
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-brand-strong">
                  Ver novidades{" "}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex w-[54%] items-center justify-center p-5 sm:p-8">
                {products.find((p) => p.images[0])?.images[0] ? (
                  <img
                    src={products.find((p) => p.images[0])?.images[0]}
                    alt=""
                    loading="lazy"
                    className="size-full object-contain mix-blend-multiply transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-slate-300">
                    <Package className="size-20" strokeWidth={1} />
                  </div>
                )}
              </div>
            </Link>
            <div className="grid grid-rows-[1fr_1fr] gap-4">
              <Link
                to="/catalogo"
                className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] border border-slate-200 bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-md sm:min-h-[230px]"
              >
                <div className="relative z-10 flex max-w-[62%] flex-col justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
                      Para presentear
                    </span>
                    <h3 className="mt-3 text-2xl font-semibold tracking-tight text-graphite">
                      Presentes
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Escolha uma peça especial para surpreender quem você gosta.
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-strong">
                    Escolher presente{" "}
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
                <div className="absolute inset-y-4 right-4 flex w-[32%] items-center justify-center rounded-2xl bg-secondary text-slate-400 transition group-hover:bg-secondary">
                  <Package className="size-12" strokeWidth={1.25} />
                </div>
              </Link>
              {miniBanner ? (
                <a
                  href={miniBanner.button_url}
                  target={miniBanner.open_in_new_tab ? "_blank" : undefined}
                  rel={miniBanner.open_in_new_tab ? "noreferrer" : undefined}
                  className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] bg-graphite text-white sm:min-h-[230px]"
                >
                  <img
                    src={miniBanner.image_url}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-graphite/95 via-graphite/65 to-transparent" />
                  <div className="relative z-10 flex max-w-[72%] flex-col items-start justify-center p-6 sm:p-7">
                    {miniBanner.eyebrow && (
                      <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-orange-300">
                        {miniBanner.eyebrow}
                      </span>
                    )}
                    <h3 className="mt-2 text-xl font-semibold leading-tight sm:text-2xl">
                      {miniBanner.title}
                    </h3>
                    {miniBanner.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-white/75">
                        {miniBanner.description}
                      </p>
                    )}
                    <span className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-white transition group-hover:bg-brand-strong">
                      {miniBanner.button_label || "Saiba mais"} <ArrowRight className="size-4" />
                    </span>
                  </div>
                </a>
              ) : (
                <Link
                  to="/catalogo"
                  className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] bg-sand text-graphite sm:min-h-[230px]"
                >
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_90%_20%,rgba(255,255,255,0.55),transparent_45%)]" />
                  <img
                    src="/bewe-monograma.svg"
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-4 bottom-4 w-36 opacity-25 sm:w-44"
                  />
                  <div className="relative z-10 flex max-w-[75%] flex-col items-start justify-center p-6 sm:p-7">
                    <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
                      Bewê
                    </span>
                    <h3 className="mt-2 text-xl font-semibold leading-tight sm:text-2xl">
                      Encontre a peça que faltava.
                    </h3>
                    <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold">
                      Conhecer catálogo{" "}
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                    </span>
                  </div>
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
