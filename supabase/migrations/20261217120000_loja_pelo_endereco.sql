-- Fase 1.3 da plataforma de lojas: o site escolhe a loja pelo endereço e o painel trabalha
-- com a loja de quem entrou.
-- - storefront_store_id(endereço): loja do domínio verificado; endereço desconhecido = Bewê
--   (até a fase de domínios, assim o site atual e as prévias da Vercel continuam abrindo a Bewê).
-- - my_admin_store_id(): loja que o usuário logado administra (ou nada).
-- - Tema, contato, chat, notificações e dados da empresa passam a ter uma linha por loja,
--   criada sozinha quando a loja nasce.
-- - Vendas recentes da vitrine por loja. Programa de pontos segue só na Bewê por enquanto.
begin;

create function public.storefront_store_id(p_host text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(
    (select d.store_id from public.store_domains d
      where d.hostname = rtrim(lower(split_part(btrim(coalesce(p_host, '')), ':', 1)), '.')
        and d.verified_at is not null),
    public.default_store_id())
$$;

create function public.my_admin_store_id() returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select s from public.acting_store_id() s where public.is_store_admin(s)
$$;

revoke all on function public.storefront_store_id(text) from public;
revoke all on function public.my_admin_store_id() from public;
grant execute on function public.storefront_store_id(text) to anon, authenticated, service_role;
grant execute on function public.my_admin_store_id() to authenticated, service_role;

-- Uma linha de configuração por loja ----------------------------------------------------
alter table public.storefront_theme drop constraint storefront_theme_single_store;
alter table public.storefront_theme drop constraint storefront_theme_pkey;
alter table public.storefront_theme add primary key (store_id);

alter table public.storefront_contact drop constraint storefront_contact_single_store;
alter table public.storefront_contact drop constraint storefront_contact_pkey;
alter table public.storefront_contact add primary key (store_id);

alter table public.storefront_webchat drop constraint storefront_webchat_id_check;
alter table public.storefront_webchat drop constraint storefront_webchat_pkey;
alter table public.storefront_webchat add primary key (store_id);

alter table public.platform_company_profile drop constraint platform_company_profile_id_check;
alter table public.platform_company_profile drop constraint platform_company_profile_pkey;
alter table public.platform_company_profile add primary key (store_id);

alter table public.storefront_notification_settings drop constraint storefront_notification_settings_id_check;
alter table public.storefront_notification_settings drop constraint storefront_notification_settings_pkey;
alter table public.storefront_notification_settings add primary key (store_id);
grant select (store_id) on public.storefront_notification_settings to anon, authenticated;

-- O painel grava a loja no próprio registro (upsert por loja).
grant insert (store_id) on public.storefront_notification_settings to authenticated;

-- Loja nova já nasce com as configurações padrão (o tema, sem linha, usa as cores padrão do site).
create function public.create_store_defaults() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  insert into public.storefront_contact (store_id) values (new.id) on conflict do nothing;
  insert into public.storefront_webchat (store_id) values (new.id) on conflict do nothing;
  insert into public.platform_company_profile (store_id) values (new.id) on conflict do nothing;
  insert into public.storefront_notification_settings (store_id) values (new.id) on conflict do nothing;
  return null;
end $$;
create trigger stores_create_defaults after insert on public.stores
  for each row execute function public.create_store_defaults();
insert into public.storefront_contact (store_id) select id from public.stores on conflict do nothing;
insert into public.storefront_webchat (store_id) select id from public.stores on conflict do nothing;
insert into public.platform_company_profile (store_id) select id from public.stores on conflict do nothing;
insert into public.storefront_notification_settings (store_id) select id from public.stores on conflict do nothing;

-- Vendas recentes da vitrine: só da loja que está sendo vista.
drop function public.get_storefront_recent_sales();
create function public.get_storefront_recent_sales(p_store uuid default null)
    returns table(product_name text, city text, state text, purchased_at timestamp with time zone)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select oi.name_snapshot, nullif(btrim(o.shipping_city), ''),
         nullif(upper(btrim(o.shipping_state::text)), ''), o.created_at
  from public.orders o join public.order_items oi on oi.order_id = o.id
  where o.store_id = coalesce(p_store, public.default_store_id())
    and o.status = 'paid' and o.created_at >= now() - interval '48 hours'
    and length(btrim(oi.name_snapshot)) > 0
  order by o.created_at desc limit 5;
$$;
comment on function public.get_storefront_recent_sales(uuid) is 'Retorna apenas nome do produto e localização aproximada de pedidos pagos recentes da loja; nunca retorna dados pessoais do comprador.';
revoke all on function public.get_storefront_recent_sales(uuid) from public;
grant execute on function public.get_storefront_recent_sales(uuid) to anon, authenticated, service_role;

-- Programa de pontos: só pedidos da Bewê até o programa ser por loja.
drop trigger orders_loyalty_points on public.orders;
create trigger orders_loyalty_points after update of status on public.orders
  for each row when (new.store_id = '00000000-0000-4000-8000-000000000001')
  execute function public.loyalty_on_order_status();

commit;
