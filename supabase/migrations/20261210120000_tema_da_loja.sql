-- Tema da loja: as cores predominantes escolhidas no painel (Aparência).
-- Hoje há uma loja só (id = 1). No modelo com várias lojas por assinatura, a chave
-- vira store_id e a leitura passa a filtrar pela loja do domínio acessado.
-- Sem linha gravada, a vitrine usa as cores padrão da Bewê.
begin;

create function public.valid_theme_colors(p jsonb) returns boolean
    language sql immutable
    set search_path to 'pg_catalog', 'public'
    as $$
  select case when jsonb_typeof(p) is distinct from 'object' then false else
    (select array_agg(k order by k) from jsonb_object_keys(p) k)
      = array['background', 'brand', 'header', 'ink']
    and not exists (
      select 1 from jsonb_each(p) e
      where jsonb_typeof(e.value) <> 'string' or (e.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$'
    )
  end
$$;

create table public.storefront_theme (
  id smallint primary key default 1 constraint storefront_theme_single_store check (id = 1),
  colors jsonb not null constraint storefront_theme_colors_valid check (public.valid_theme_colors(colors)),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.storefront_theme enable row level security;

create policy "public reads storefront theme" on public.storefront_theme
  for select to anon, authenticated using (true);
create policy "admins manage storefront theme" on public.storefront_theme
  to authenticated
  using (public.has_role('admin'::public.app_role))
  with check (public.has_role('admin'::public.app_role));

revoke all on table public.storefront_theme from anon, authenticated;
grant select on table public.storefront_theme to anon, authenticated;
grant insert, update on table public.storefront_theme to authenticated;
grant all on table public.storefront_theme to service_role;

commit;
