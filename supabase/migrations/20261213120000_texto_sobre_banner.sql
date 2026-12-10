-- Banner: escolher se o título e o botão aparecem por cima da arte.
-- Artes que já trazem o texto ficam sem nada por cima (padrão); a arte inteira vira o link.
alter table public.homepage_hero_slides
  add column if not exists show_text boolean not null default false;

comment on column public.homepage_hero_slides.show_text is
  'Mostra título, texto e botão sobre a arte (canto inferior esquerdo). Falso: só a arte, clicável.';
