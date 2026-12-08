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
import { getSupabase } from "@/lib/supabase";
import { fetchHomeBanners, type BannerAudience } from "@/lib/homeBanners";
import { SiteShell } from "@/components/shop/SiteShell";
import { ProductCard } from "@/components/shop/ProductCard";
import { catalogService } from "@/services";
import { categoriesOf } from "@/services/catalog";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cinee | Equipamentos profissionais para sua produção" },
      {
        name: "description",
        content: "Explore equipamentos profissionais de áudio, vídeo e iluminação na Cinee.",
      },
      { property: "og:title", content: "Cinee | Equipamentos profissionais" },
      {
        property: "og:description",
        content: "Equipamentos profissionais de áudio, vídeo e iluminação para sua produção.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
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
  audience?: BannerAudience;
};

function Index() {
  const [slideIndex, setSlideIndex] = useState(0);
  // A chave inclui a conta: ao entrar como revendedor (ou sair), os banners visíveis mudam.
  const [viewerId, setViewerId] = useState<string | null>(null);
  useEffect(() => {
    const sb = getSupabase();
    void sb.auth.getSession().then(({ data }) => setViewerId(data.session?.user.id ?? null));
    const { data: listener } = sb.auth.onAuthStateChange((_event, session) =>
      setViewerId(session?.user.id ?? null),
    );
    return () => listener.subscription.unsubscribe();
  }, []);
  const heroSlides = useQuery({
    queryKey: ["homepage-hero-slides", viewerId],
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
  const products = catalog.data && !catalog.data.isDemo ? catalog.data.products : [];
  const categories = categoriesOf(products);
  const featured = products.slice(0, 8);

  return (
    <SiteShell>
      <section className="bg-white">
        <div className="border-b border-slate-200 bg-[#202329] text-white">
          <div className="mx-auto flex max-w-7xl items-center gap-x-6 overflow-x-auto whitespace-nowrap px-4 py-2 text-[11px] [scrollbar-width:none] [&>*]:shrink-0 sm:flex-wrap sm:gap-x-8 sm:gap-y-2 font-medium tracking-wide text-white/75 sm:justify-start">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-3.5 text-[#ff681f]" /> Compra segura e atendimento
              especializado
            </span>
            <span className="hidden h-3 w-px bg-white/20 sm:block" />
            <span className="inline-flex items-center gap-2">
              <Truck className="size-3.5 text-[#ff681f]" /> Enviamos para todo o Brasil
            </span>
            <span className="hidden h-3 w-px bg-white/20 sm:block" />
            <span>Condições especiais para revendedores aprovados</span>
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-4 pt-4 sm:pb-7 sm:pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e95b19]">
                Explore a Cinee
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#171a1f] sm:text-2xl">
                Equipamentos profissionais para sua produção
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
                className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#ff681f] hover:bg-orange-50 hover:text-[#c94b12]"
              >
                {category}
              </Link>
            ))}
            <Link
              to="/revendedor"
              className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#ff681f] hover:bg-orange-50 hover:text-[#c94b12]"
            >
              Seja revendedor
            </Link>
          </nav>
          <div className="relative isolate overflow-hidden rounded-xl border border-slate-200 bg-[#202329] shadow-sm">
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
                        className="inline-flex items-center gap-2 rounded-md bg-[#ff681f] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#e95712] sm:text-sm"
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
                        className="inline-flex items-center gap-2 rounded-md bg-[#ff681f] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#e95712] sm:text-sm"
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
                        className={`h-1.5 rounded-full transition-all ${index === slideIndex ? "w-6 bg-[#ff681f]" : "w-2 bg-white/70"}`}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex min-h-[176px] flex-col justify-center bg-[linear-gradient(110deg,#202329,#353a42)] px-5 py-6 sm:min-h-[360px] sm:px-12 sm:py-10">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-orange-300">
                  Cinee · Seleção profissional
                </p>
                <h2 className="mt-3 max-w-xl text-2xl font-semibold leading-tight text-white sm:text-4xl">
                  Tecnologia para imagem, luz e som.
                </h2>
                <p className="mt-3 hidden max-w-lg text-sm leading-6 text-white/70 sm:block">
                  Explore nosso catálogo de equipamentos profissionais e encontre a solução para sua
                  produção.
                </p>
                <Link
                  to="/catalogo"
                  className="mt-5 inline-flex w-fit items-center gap-2 rounded-md bg-[#ff681f] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#e95712]"
                >
                  Explorar produtos <ArrowRight className="size-4" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="bg-[#f1f2f4]">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:py-10">
          <div className="flex flex-wrap items-end justify-between gap-2 sm:gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#e95b19]">
                Seleção MCI
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:mt-2 sm:text-4xl">
                Produtos em destaque
              </h2>
              <p className="mt-2 hidden text-sm sm:block text-muted-foreground">
                Conheça os equipamentos disponíveis no catálogo.
              </p>
            </div>
            <Link
              to="/catalogo"
              className="inline-flex items-center gap-2 text-sm font-semibold hover:text-[#e95b19]"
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
                className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#e95b19]"
              >
                Abrir catálogo <ArrowRight className="size-4" />
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#f3f4f6] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-3xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#e95b19]">
                Universo MCI
              </p>
              <h2 className="mt-2 text-3xl font-semibold leading-tight tracking-[-0.04em] text-[#14181d] sm:text-4xl">
                Tudo para tirar sua produção do papel.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600">
                Equipamentos profissionais, acessórios e oportunidades para quem vive o audiovisual.
              </p>
            </div>
            <Link
              to="/catalogo"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:border-[#ff681f] hover:text-[#e95b19]"
            >
              Explorar catálogo <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.25fr_0.9fr]">
            <Link
              to="/catalogo"
              search={{ categoria: "Iluminação" }}
              className="group relative isolate flex min-h-[420px] overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg sm:min-h-[470px]"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_76%_46%,rgba(226,232,240,0.55),transparent_38%)]" />
              <div className="relative z-10 flex w-[52%] flex-col justify-between p-7 sm:p-10">
                <div>
                  <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#e95b19]">
                    <span className="size-1.5 rounded-full bg-[#e95b19]" />
                    Iluminação profissional
                  </span>
                  <h3 className="mt-5 text-3xl font-semibold leading-tight tracking-[-0.04em] text-[#171a1f] sm:text-4xl">
                    A luz certa.
                    <br />A cena perfeita.
                  </h3>
                  <p className="mt-4 max-w-xs text-sm leading-6 text-slate-600">
                    Explore soluções de iluminação para dar precisão, atmosfera e identidade à sua
                    produção.
                  </p>
                </div>
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#d64f13]">
                  Explorar iluminação{" "}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex w-[54%] items-center justify-center p-5 sm:p-8">
                {products.find((p) => p.category.trim().toLocaleLowerCase("pt-BR") === "iluminação")
                  ?.images?.[0] ? (
                  <img
                    src={
                      products.find(
                        (p) => p.category.trim().toLocaleLowerCase("pt-BR") === "iluminação",
                      )?.images?.[0]
                    }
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
              <div className="absolute bottom-5 right-5 rounded-full bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-500">
                01 · Categoria
              </div>
            </Link>
            <div className="grid grid-rows-[1fr_1fr] gap-4">
              <Link
                to="/catalogo"
                search={{ categoria: "Acessórios" }}
                className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] border border-slate-200 bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-md sm:min-h-[230px]"
              >
                <div className="relative z-10 flex max-w-[62%] flex-col justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e95b19]">
                      Finalize seu setup
                    </span>
                    <h3 className="mt-3 text-2xl font-semibold tracking-tight text-[#171a1f]">
                      Acessórios
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Peças essenciais, conexões e complementos para trabalhar com mais praticidade.
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#c64c12]">
                    Descobrir acessórios{" "}
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
                <div className="absolute inset-y-4 right-4 flex w-[32%] items-center justify-center rounded-2xl bg-[#f2f5f8] text-slate-400 transition group-hover:bg-[#e9eef4]">
                  <Package className="size-12" strokeWidth={1.25} />
                </div>
              </Link>
              {miniBanner ? (
                <a
                  href={miniBanner.button_url}
                  target={miniBanner.open_in_new_tab ? "_blank" : undefined}
                  rel={miniBanner.open_in_new_tab ? "noreferrer" : undefined}
                  className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] bg-[#10232e] text-white sm:min-h-[230px]"
                >
                  <img
                    src={miniBanner.image_url}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#0b1b26]/95 via-[#0b1b26]/65 to-transparent" />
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
                    <span className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#ff681f] px-3.5 py-2 text-xs font-bold text-white transition group-hover:bg-[#e95712]">
                      {miniBanner.button_label || "Saiba mais"} <ArrowRight className="size-4" />
                    </span>
                  </div>
                </a>
              ) : (
                <Link
                  to="/catalogo"
                  className="group relative isolate flex min-h-[220px] overflow-hidden rounded-[28px] bg-[#10232e] text-white sm:min-h-[230px]"
                >
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_90%_20%,rgba(255,104,31,0.25),transparent_45%),linear-gradient(120deg,#10232e,#162d3b)]" />
                  <div className="relative z-10 flex max-w-[75%] flex-col items-start justify-center p-6 sm:p-7">
                    <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-orange-300">
                      Cinee
                    </span>
                    <h3 className="mt-2 text-xl font-semibold leading-tight sm:text-2xl">
                      Tecnologia para sua próxima produção.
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

      <section className="mx-auto max-w-7xl px-4 py-14 sm:py-20">
        <div className="relative overflow-hidden rounded-3xl bg-[#171a1f] px-6 py-10 text-white sm:px-10 sm:py-12 lg:flex lg:items-center lg:justify-between lg:px-14">
          <div className="absolute -right-12 -top-24 size-72 rounded-full bg-[#ff681f]/15 blur-3xl" />
          <div className="relative max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#ff8a50]">
              Cresça com a MCI
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              Sua próxima oportunidade pode começar aqui.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-white/60 sm:text-base">
              Tenha acesso a uma operação pensada para clientes, revendedores e afiliados.
            </p>
          </div>
          <div className="relative mt-7 flex shrink-0 flex-wrap gap-3 lg:mt-0 lg:pl-8">
            <Link
              to="/cadastro"
              className="inline-flex items-center gap-2 rounded-xl bg-[#ff681f] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#e95712]"
            >
              Seja parceiro <ArrowRight className="size-4" />
            </Link>
            <Link
              to="/revendedor"
              className="inline-flex items-center rounded-xl border border-white/20 px-5 py-3 text-sm font-semibold transition hover:bg-white/5"
            >
              Conheça o programa
            </Link>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
