import type { HeroSlide } from "@/components/shop/homeParts";
import type { CatalogProduct } from "@/services/catalog";
import type { StoreIdentity } from "@/services/storeIdentity";

/** Tudo que a página inicial já calculou; cada template só decide como mostrar. */
export type HomeData = {
  store: StoreIdentity;
  slides: HeroSlide[];
  activeSlide: HeroSlide | undefined;
  slideIndex: number;
  setSlideIndex: (i: number) => void;
  miniBanner: HeroSlide | undefined;
  categories: string[];
  coverOf: (category: string) => string | undefined;
  shelves: { title: string; category: string | null; items: CatalogProduct[] }[];
  loading: boolean;
};
