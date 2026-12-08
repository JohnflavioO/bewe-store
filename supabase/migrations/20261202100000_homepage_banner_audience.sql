-- Store House: banners da home com público definido.
-- 'todos'      → qualquer visitante (comportamento atual; todos os banners existentes ficam assim).
-- 'revendedor' → somente usuários com o papel revendedor, filtrado pelo próprio banco (RLS).
-- As imagens continuam no bucket público homepage-banners: o banco oculta o banner,
-- mas quem souber o endereço exato da imagem ainda consegue abri-la.

alter table public.homepage_hero_slides
  add column if not exists audience text not null default 'todos';

alter table public.homepage_hero_slides
  drop constraint if exists homepage_hero_slides_audience_check;
alter table public.homepage_hero_slides
  add constraint homepage_hero_slides_audience_check check (audience in ('todos', 'revendedor'));

-- Leitura pública: só banners ativos, dentro do período e destinados a todos.
drop policy if exists "Public can read active homepage hero slides" on public.homepage_hero_slides;
create policy "Public can read active homepage hero slides"
on public.homepage_hero_slides for select to anon, authenticated
using (
  audience = 'todos'
  and is_active = true
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

-- Leitura de revenda: banners ativos destinados a revendedores, só para quem tem o papel.
drop policy if exists "Resellers read active reseller homepage slides" on public.homepage_hero_slides;
create policy "Resellers read active reseller homepage slides"
on public.homepage_hero_slides for select to authenticated
using (
  audience = 'revendedor'
  and is_active = true
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
  and public.has_role('revendedor'::public.app_role)
);

comment on column public.homepage_hero_slides.audience is
  'Público do banner: todos (qualquer visitante) ou revendedor (somente revendedores aprovados, via RLS).';
