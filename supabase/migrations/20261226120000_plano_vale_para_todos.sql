-- O plano vale para todas as lojas, inclusive a Bewê e quem também é super admin.
-- - store_features: templates e Clube vêm só do plano (sem exceção para a Bewê).
-- - Limite de produtos: vale também para o super admin (antes ele passava do limite).
-- - Essencial: limite de 60 produtos (era 50); a Bewê sem plano passa para o Essencial.
begin;

create or replace function public.store_features(p_store uuid)
    returns table(templates boolean, loyalty boolean, template text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(p.allow_templates, false),
         coalesce(p.allow_loyalty, false),
         case when coalesce(p.allow_templates, false) then s.template else 'classico' end
    from public.stores s
    left join public.store_subscriptions sub on sub.store_id = s.id
    left join public.plans p on p.id = sub.plan_id
   where s.id = p_store
$$;

create or replace function public.enforce_plan_product_limit() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_max integer; v_count integer;
begin
  select p.max_products into v_max
    from public.store_subscriptions s join public.plans p on p.id = s.plan_id
   where s.store_id = new.store_id;
  if v_max is null then return new; end if;
  select count(*) into v_count from public.products where store_id = new.store_id;
  if v_count >= v_max then
    raise exception 'Seu plano permite até % produtos. Troque de plano para cadastrar mais.', v_max
      using errcode = '23514';
  end if;
  return new;
end $$;

update public.plans set max_products = 60 where lower(name) = 'essencial';

-- A Bewê fica no Essencial se ainda estiver sem plano (antes ela era exceção).
update public.store_subscriptions
   set plan_id = (select id from public.plans where lower(name) = 'essencial' order by sort_order limit 1)
 where store_id = '00000000-0000-4000-8000-000000000001'
   and plan_id is null
   and exists (select 1 from public.plans where lower(name) = 'essencial');

commit;
