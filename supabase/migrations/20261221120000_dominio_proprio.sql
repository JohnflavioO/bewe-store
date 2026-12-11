-- Fase 4: domínio próprio da loja.
-- O lojista cadastra o domínio pelo painel; o servidor (com a chave da Vercel) grava em store_domains
-- e marca verified_at quando a Vercel confirma o DNS.
-- - storefront_store_id: domínio cadastrado abre a própria loja mesmo antes da verificação
--   (sem isso, o endereço cairia na Bewê enquanto o DNS propaga).
-- - platform_stores_overview: devolve também os domínios aguardando DNS (pending_domains).
begin;

create or replace function public.storefront_store_id(p_host text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with h as (select rtrim(lower(split_part(btrim(coalesce(p_host, '')), ':', 1)), '.') as host)
  select coalesce(
    (select d.store_id from public.store_domains d, h where d.hostname = h.host),
    (select s.id from public.stores s, h
      where h.host ~ '^[a-z0-9-]+\.shopconect\.com\.br$'
        and s.slug = split_part(h.host, '.', 1)),
    public.default_store_id())
$$;

drop function public.platform_stores_overview();
create function public.platform_stores_overview()
    returns table(id uuid, slug text, name text, status text, created_at timestamptz,
                  products integer, published_products integer, paid_orders integer,
                  paid_total numeric, members jsonb, domains text[],
                  plan_id uuid, plan_name text, subscription_status text,
                  trial_ends_at timestamptz, current_period_end timestamptz,
                  pending_domains text[])
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return query
  select s.id, s.slug, s.name, s.status, s.created_at,
    (select count(*)::int from public.products p where p.store_id = s.id),
    (select count(*)::int from public.products p where p.store_id = s.id and p.status = 'published'),
    (select count(*)::int from public.orders o where o.store_id = s.id and o.status = 'paid'),
    (select coalesce(sum(o.total), 0) from public.orders o where o.store_id = s.id and o.status = 'paid'),
    coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email::text, 'role', m.role)
                               order by m.role desc, u.email)
              from public.store_members m join auth.users u on u.id = m.user_id
              where m.store_id = s.id), '[]'::jsonb),
    coalesce((select array_agg(d.hostname order by d.is_primary desc, d.hostname)
              from public.store_domains d where d.store_id = s.id and d.verified_at is not null), '{}'),
    sub.plan_id, pl.name, sub.status, sub.trial_ends_at, sub.current_period_end,
    coalesce((select array_agg(d.hostname order by d.hostname)
              from public.store_domains d where d.store_id = s.id and d.verified_at is null), '{}')
  from public.stores s
  left join public.store_subscriptions sub on sub.store_id = s.id
  left join public.plans pl on pl.id = sub.plan_id
  order by s.created_at;
end $$;
revoke all on function public.platform_stores_overview() from public;
grant execute on function public.platform_stores_overview() to authenticated, service_role;

commit;
