-- Fase 3 da plataforma de lojas: planos, assinatura de cada loja e cadastro pela Shopconect.
-- - plans: planos que o super admin cria na Central (preço mensal, limite de produtos, dias de teste).
-- - store_subscriptions: plano e situação da assinatura de cada loja.
-- - create_my_store(): o lojista logado cria a própria loja (uma por conta) em período de teste.
-- - store_slug_available(): confere se o endereço está livre (tela de cadastro).
-- - Endereço automático: <endereço>.shopconect.com.br abre a loja.
-- - Limite de produtos do plano conferido no banco.
-- A cobrança automática (operadora de pagamento) entra numa próxima etapa; até lá a Central
-- marca a situação da assinatura à mão.
begin;

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint plans_name_length check (length(btrim(name)) between 2 and 40),
  description text not null default '' constraint plans_description_length check (length(description) <= 300),
  price_monthly numeric(10,2) not null constraint plans_price check (price_monthly >= 0),
  max_products integer constraint plans_max_products check (max_products is null or max_products > 0),
  trial_days integer not null default 14 constraint plans_trial_days check (trial_days between 0 and 90),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.plans is 'Planos de assinatura da plataforma. max_products null = sem limite.';

create table public.store_subscriptions (
  store_id uuid primary key references public.stores(id) on delete cascade,
  plan_id uuid references public.plans(id) on delete restrict,
  status text not null default 'trialing'
    constraint store_subscriptions_status check (status in ('trialing', 'active', 'past_due', 'canceled', 'courtesy')),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  notes text not null default '' constraint store_subscriptions_notes check (length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.store_subscriptions.status is
  'trialing: em teste; active: em dia; past_due: pagamento atrasado; canceled: cancelada; courtesy: cortesia (sem cobrança).';

-- A Bewê, loja nº 1, é cortesia.
insert into public.store_subscriptions (store_id, status)
select id, 'courtesy' from public.stores on conflict do nothing;

create function public.touch_updated_at() returns trigger
    language plpgsql
    set search_path to 'pg_catalog'
    as $$ begin new.updated_at := now(); return new; end $$;
create trigger plans_touch_updated_at before update on public.plans
  for each row execute function public.touch_updated_at();
create trigger store_subscriptions_touch_updated_at before update on public.store_subscriptions
  for each row execute function public.touch_updated_at();

alter table public.plans enable row level security;
alter table public.store_subscriptions enable row level security;
create policy "public reads active plans" on public.plans
  for select to anon, authenticated using (is_active);
create policy "platform admins manage plans" on public.plans
  to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy "store admins read own subscription" on public.store_subscriptions
  for select to authenticated using (public.is_store_admin(store_id));
create policy "platform admins manage subscriptions" on public.store_subscriptions
  to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

revoke all on table public.plans, public.store_subscriptions from anon, authenticated;
grant select on table public.plans to anon, authenticated;
grant insert, update, delete on table public.plans to authenticated;
grant select, insert, update, delete on table public.store_subscriptions to authenticated;
grant all on table public.plans, public.store_subscriptions to service_role;

-- Cadastro de loja pelo próprio lojista ------------------------------------------------------
create function public.store_slug_available(p_slug text) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select p_slug ~ '^[a-z0-9](-?[a-z0-9])*$' and length(p_slug) between 3 and 40
     and p_slug not in ('www', 'app', 'api', 'admin', 'central', 'painel', 'suporte', 'ajuda', 'blog',
       'mail', 'email', 'status', 'static', 'cdn', 'assets', 'loja', 'lojas', 'conta', 'login', 'cadastro')
     and not exists (select 1 from public.stores where slug = p_slug)
$$;

create function public.create_my_store(p_name text, p_slug text, p_plan uuid) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid; v_trial integer;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para criar a loja.' using errcode = '42501';
  end if;
  -- Uma loja por conta no cadastro (mais lojas, só pela Central).
  if exists (select 1 from public.store_members where user_id = auth.uid()) then
    raise exception 'Esta conta já administra uma loja.' using errcode = '23505';
  end if;
  select trial_days into v_trial from public.plans where id = p_plan and is_active;
  if v_trial is null then
    raise exception 'Escolha um plano válido.' using errcode = '22023';
  end if;
  if not public.store_slug_available(p_slug) then
    raise exception 'Esse endereço não está disponível.' using errcode = '23505';
  end if;
  insert into public.stores (name, slug) values (btrim(p_name), p_slug) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, auth.uid(), 'owner');
  insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at)
  values (v_store, p_plan, case when v_trial > 0 then 'trialing' else 'active' end,
          case when v_trial > 0 then now() + make_interval(days => v_trial) end)
  on conflict (store_id) do update set plan_id = excluded.plan_id, status = excluded.status,
    trial_ends_at = excluded.trial_ends_at;
  return v_store;
end $$;

-- Loja criada pela Central nasce em teste sem plano; a Central escolhe o plano depois.
create function public.create_store_subscription() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  insert into public.store_subscriptions (store_id, status, trial_ends_at)
  values (new.id, 'trialing', now() + interval '14 days') on conflict do nothing;
  return null;
end $$;
create trigger stores_create_subscription after insert on public.stores
  for each row execute function public.create_store_subscription();

revoke all on function public.store_slug_available(text) from public;
revoke all on function public.create_my_store(text, text, uuid) from public;
grant execute on function public.store_slug_available(text) to anon, authenticated, service_role;
grant execute on function public.create_my_store(text, text, uuid) to authenticated, service_role;

-- Endereço automático: <endereço>.shopconect.com.br -------------------------------------------
create or replace function public.storefront_store_id(p_host text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with h as (select rtrim(lower(split_part(btrim(coalesce(p_host, '')), ':', 1)), '.') as host)
  select coalesce(
    (select d.store_id from public.store_domains d, h where d.hostname = h.host and d.verified_at is not null),
    (select s.id from public.stores s, h
      where h.host ~ '^[a-z0-9-]+\.shopconect\.com\.br$'
        and s.slug = split_part(h.host, '.', 1)),
    public.default_store_id())
$$;

-- Limite de produtos do plano ------------------------------------------------------------
create function public.enforce_plan_product_limit() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_max integer; v_count integer;
begin
  select p.max_products into v_max
    from public.store_subscriptions s join public.plans p on p.id = s.plan_id
   where s.store_id = new.store_id;
  if v_max is null or public.is_platform_admin() then return new; end if;
  select count(*) into v_count from public.products where store_id = new.store_id;
  if v_count >= v_max then
    raise exception 'Seu plano permite até % produtos. Troque de plano para cadastrar mais.', v_max
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger products_plan_limit before insert on public.products
  for each row execute function public.enforce_plan_product_limit();

-- Resumo da Central com plano e assinatura --------------------------------------------------
drop function public.platform_stores_overview();
create function public.platform_stores_overview()
    returns table(id uuid, slug text, name text, status text, created_at timestamptz,
                  products integer, published_products integer, paid_orders integer,
                  paid_total numeric, members jsonb, domains text[],
                  plan_id uuid, plan_name text, subscription_status text,
                  trial_ends_at timestamptz, current_period_end timestamptz)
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
              from public.store_domains d where d.store_id = s.id), '{}'),
    sub.plan_id, pl.name, sub.status, sub.trial_ends_at, sub.current_period_end
  from public.stores s
  left join public.store_subscriptions sub on sub.store_id = s.id
  left join public.plans pl on pl.id = sub.plan_id
  order by s.created_at;
end $$;
revoke all on function public.platform_stores_overview() from public;
grant execute on function public.platform_stores_overview() to authenticated, service_role;

commit;
