-- Fase 1.1 da plataforma de lojas: a base no banco.
-- Cria lojas, endereços, membros (quem administra cada loja) e o super admin da plataforma,
-- e marca cada dado principal com a loja dona (store_id). Tudo o que já existe fica com a
-- Bewê, a loja nº 1. As regras de acesso continuam as mesmas nesta etapa: o site não muda.
-- Próximas etapas: regras por loja (1.2) e o site escolher a loja pelo endereço (1.3).
begin;

-- Lojas -----------------------------------------------------------------------------------
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint stores_slug_format check (slug ~ '^[a-z0-9](-?[a-z0-9])*$' and length(slug) between 3 and 40)
    constraint stores_slug_reserved check (slug not in (
      'www', 'app', 'api', 'admin', 'central', 'painel', 'suporte', 'ajuda', 'blog', 'mail',
      'email', 'status', 'static', 'cdn', 'assets', 'loja', 'lojas', 'conta', 'login', 'cadastro')),
  name text not null constraint stores_name_length check (length(btrim(name)) between 2 and 80),
  status text not null default 'active'
    constraint stores_status check (status in ('active', 'suspended', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.stores is 'Lojas da plataforma. A Bewê é a loja nº 1.';

-- Loja nº 1 com id fixo: os dados que já existem são dela.
insert into public.stores (id, slug, name)
values ('00000000-0000-4000-8000-000000000001', 'bewe', 'Bewê Acessórios');

-- Loja usada quando uma gravação ainda não informa a loja. Temporário: a partir da etapa 1.3
-- o site e o painel informam a loja de cada gravação, e esta função sai.
create function public.default_store_id() returns uuid
    language sql immutable
    set search_path to 'pg_catalog'
    as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;

-- Endereços: subdomínio da plataforma e domínio próprio. Só endereço verificado abre a loja.
create table public.store_domains (
  hostname text primary key
    constraint store_domains_hostname_format check (
      hostname = lower(hostname) and hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null default 'custom' constraint store_domains_kind check (kind in ('platform', 'custom')),
  is_primary boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index store_domains_store_id_idx on public.store_domains (store_id);
create unique index store_domains_one_primary on public.store_domains (store_id) where is_primary;

-- Super admin da plataforma (a Central). Ninguém se cadastra aqui pelo site:
-- a linha é inserida no SQL Editor do Supabase pelo dono da plataforma.
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Quem administra cada loja (o lojista e a equipe dele).
create table public.store_members (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' constraint store_members_role check (role in ('owner', 'admin')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index store_members_user_id_idx on public.store_members (user_id);

-- Quem já administra a Bewê vira dono da loja nº 1.
insert into public.store_members (store_id, user_id, role)
select public.default_store_id(), user_id, 'owner' from public.user_roles where role = 'admin'
on conflict do nothing;

-- Funções de acesso -----------------------------------------------------------------------
create function public.is_platform_admin() returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select auth.uid() is not null
     and exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

/* Administra a loja: super admin ou membro de loja não cancelada. */
create function public.is_store_admin(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select auth.uid() is not null and (
    public.is_platform_admin()
    or exists (
      select 1 from public.store_members m join public.stores s on s.id = m.store_id
      where m.store_id = p_store and m.user_id = auth.uid() and s.status <> 'canceled'))
$$;

/* Loja aberta neste endereço (sem porta, sem ponto final). Null: nenhuma. */
create function public.store_for_host(p_host text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select d.store_id from public.store_domains d join public.stores s on s.id = d.store_id
  where d.hostname = rtrim(lower(split_part(btrim(coalesce(p_host, '')), ':', 1)), '.')
    and d.verified_at is not null and s.status = 'active'
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.is_store_admin(uuid) from public;
revoke all on function public.store_for_host(text) from public;
grant execute on function public.is_platform_admin() to anon, authenticated, service_role;
grant execute on function public.is_store_admin(uuid) to anon, authenticated, service_role;
grant execute on function public.store_for_host(text) to anon, authenticated, service_role;
grant execute on function public.default_store_id() to anon, authenticated, service_role;

-- Regras de acesso das tabelas novas ------------------------------------------------------
alter table public.stores enable row level security;
alter table public.store_domains enable row level security;
alter table public.platform_admins enable row level security;
alter table public.store_members enable row level security;

create policy "public reads active stores" on public.stores
  for select to anon, authenticated using (status = 'active');
create policy "store admins read own store" on public.stores
  for select to authenticated using (public.is_store_admin(id));
create policy "platform admins manage stores" on public.stores
  to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "public reads verified domains" on public.store_domains
  for select to anon, authenticated using (verified_at is not null);
create policy "store admins read own domains" on public.store_domains
  for select to authenticated using (public.is_store_admin(store_id));
create policy "platform admins manage domains" on public.store_domains
  to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "users see own platform admin row" on public.platform_admins
  for select to authenticated using (user_id = auth.uid());

create policy "members see own memberships" on public.store_members
  for select to authenticated using (user_id = auth.uid() or public.is_store_admin(store_id));
create policy "platform admins manage members" on public.store_members
  to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

revoke all on table public.stores, public.store_domains, public.platform_admins, public.store_members
  from anon, authenticated;
grant select on table public.stores, public.store_domains to anon, authenticated;
grant insert, update, delete on table public.stores, public.store_domains to authenticated;
grant select on table public.platform_admins to authenticated;
grant select, insert, update, delete on table public.store_members to authenticated;
grant all on table public.stores, public.store_domains, public.platform_admins, public.store_members
  to service_role;

-- Loja dona de cada dado ------------------------------------------------------------------
-- Só nas tabelas principais; as tabelas filhas (fotos, itens do pedido, etc.) seguem a loja
-- do produto, do pedido ou da campanha a que pertencem.
do $$
declare
  t text;
begin
  foreach t in array array[
    'products', 'product_categories', 'orders', 'homepage_hero_slides',
    'marketing_coupons', 'marketing_promotions', 'loyalty_points_ledger', 'loyalty_settings',
    'platform_company_profile', 'platform_settings', 'shipping_provider_credentials',
    'storefront_notifications', 'storefront_notification_settings', 'storefront_webchat',
    'storefront_theme', 'storefront_contact', 'admin_user_permissions', 'admin_user_access_audit'
  ] loop
    execute format(
      'alter table public.%I add column store_id uuid not null default public.default_store_id()
         references public.stores(id) on delete restrict', t);
    execute format('create index %I on public.%I (store_id)', t || '_store_id_idx', t);
  end loop;
end $$;

commit;
