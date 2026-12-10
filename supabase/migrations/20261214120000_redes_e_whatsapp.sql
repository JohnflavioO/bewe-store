-- Contato da loja: links das redes sociais (rodapé) e o WhatsApp do balão de atendimento.
-- Uma linha só (id = 1), como o tema da loja. Leitura pública; só o admin grava.
begin;

create function public.valid_social_links(p jsonb) returns boolean
    language sql immutable
    set search_path to 'pg_catalog', 'public'
    as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) e
    where e.key not in ('instagram', 'facebook', 'tiktok', 'youtube', 'pinterest')
       or jsonb_typeof(e.value) <> 'string'
       or (e.value #>> '{}') !~ '^https://[^\s]+$'
       or length(e.value #>> '{}') > 300
  )
$$;

create table public.storefront_contact (
  id smallint primary key default 1 constraint storefront_contact_single_store check (id = 1),
  whatsapp text not null default ''
    constraint storefront_contact_whatsapp check (whatsapp = '' or whatsapp ~ '^[0-9]{12,13}$'),
  whatsapp_message text not null default ''
    constraint storefront_contact_message check (length(whatsapp_message) <= 300),
  whatsapp_position text not null default 'right'
    constraint storefront_contact_position check (whatsapp_position in ('right', 'left')),
  social jsonb not null default '{}'::jsonb
    constraint storefront_contact_social check (public.valid_social_links(social)),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.storefront_contact enable row level security;

create policy "public reads storefront contact" on public.storefront_contact
  for select to anon, authenticated using (true);
create policy "admins manage storefront contact" on public.storefront_contact
  to authenticated
  using (public.has_role('admin'::public.app_role))
  with check (public.has_role('admin'::public.app_role));

revoke all on table public.storefront_contact from anon, authenticated;
grant select on table public.storefront_contact to anon, authenticated;
grant insert, update on table public.storefront_contact to authenticated;
grant all on table public.storefront_contact to service_role;

commit;
