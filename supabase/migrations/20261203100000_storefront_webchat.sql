-- Webchat de atendimento (Tendidesk) na loja.
-- Uma única linha (id = 1) guarda o código de instalação colado no admin.
-- O site público só lê o código quando ele está ativo; só admin altera.
-- Proposta: aplicar no Supabase (SQL Editor) antes de usar a tela Admin > Webchat.
begin;

create table if not exists public.storefront_webchat (
  id smallint primary key default 1 check (id = 1),
  provider text not null default 'tendidesk' check (length(btrim(provider)) between 2 and 40),
  embed_code text not null default '' check (length(embed_code) <= 20000),
  is_active boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.storefront_webchat (id) values (1) on conflict (id) do nothing;

alter table public.storefront_webchat enable row level security;

drop policy if exists "storefront webchat public active read" on public.storefront_webchat;
create policy "storefront webchat public active read"
  on public.storefront_webchat for select to anon, authenticated
  using (is_active = true and length(btrim(embed_code)) > 0);

drop policy if exists "storefront webchat admin read" on public.storefront_webchat;
create policy "storefront webchat admin read"
  on public.storefront_webchat for select to authenticated
  using (public.has_role('admin'::public.app_role));

drop policy if exists "storefront webchat admin update" on public.storefront_webchat;
create policy "storefront webchat admin update"
  on public.storefront_webchat for update to authenticated
  using (public.has_role('admin'::public.app_role))
  with check (public.has_role('admin'::public.app_role) and id = 1);

grant select on public.storefront_webchat to anon, authenticated;
grant update (provider, embed_code, is_active, updated_at, updated_by) on public.storefront_webchat to authenticated;

commit;
