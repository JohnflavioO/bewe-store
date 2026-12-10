-- Plano da loja no painel do lojista: nome da loja, plano, situação da assinatura e uso de produtos.
-- Lê o plano mesmo se ele estiver inativo no cadastro (a regra pública só mostra planos ativos).
begin;

create function public.my_store_plan()
    returns table(store_id uuid, store_name text, store_slug text, plan_name text,
                  price_monthly numeric, max_products integer, products integer,
                  subscription_status text, trial_ends_at timestamptz, current_period_end timestamptz)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select s.id, s.name, s.slug, p.name, p.price_monthly, p.max_products,
         (select count(*)::int from public.products pr where pr.store_id = s.id),
         sub.status, sub.trial_ends_at, sub.current_period_end
    from public.stores s
    left join public.store_subscriptions sub on sub.store_id = s.id
    left join public.plans p on p.id = sub.plan_id
   where s.id = public.my_admin_store_id()
     and public.is_store_admin(s.id)
$$;

revoke all on function public.my_store_plan() from public;
grant execute on function public.my_store_plan() to authenticated, service_role;

commit;
