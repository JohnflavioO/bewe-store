-- Cobrança da Shopconect pela Stone (Pagar.me): assinatura dos planos e taxa de implantação.
-- - plans: taxa de implantação (opcional para o lojista, paga uma vez) e o id do plano na Pagar.me.
-- - store_subscriptions: situação da taxa e dados da assinatura na Pagar.me.
-- - platform_secrets: chave secreta e segredo do aviso (webhook). Só o servidor lê (sem acesso pelo site).
-- - billing_events: avisos da Pagar.me já recebidos (evita processar o mesmo duas vezes).
-- - billing_checkouts: links de pagamento criados (reaproveita um link recente).
-- - create_my_store ganha p_setup (o lojista pediu a implantação no cadastro).
-- - my_store_plan e platform_stores_overview devolvem a taxa e a cobrança.
begin;

alter table public.plans
  add column setup_fee numeric(10,2) not null default 149
    constraint plans_setup_fee check (setup_fee >= 0),
  add column pagarme_plan_id text;
comment on column public.plans.setup_fee is
  'Taxa de implantação (única, opcional para o lojista). 0 = o plano não oferece implantação.';
comment on column public.plans.pagarme_plan_id is
  'Plano correspondente na Pagar.me (publicado pela Central).';

alter table public.store_subscriptions
  add column setup_fee_status text not null default 'none'
    constraint store_subscriptions_setup_status check (setup_fee_status in ('none', 'pending', 'paid', 'waived')),
  add column setup_fee_amount numeric(10,2),
  add column setup_paid_at timestamptz,
  add column setup_order_id text,
  add column pagarme_subscription_id text,
  add column pagarme_customer_id text,
  add column next_billing_at timestamptz,
  add column card_brand text,
  add column card_last_digits text,
  add column billing_synced_at timestamptz;
create unique index store_subscriptions_pagarme_sub_uq
  on public.store_subscriptions (pagarme_subscription_id) where pagarme_subscription_id is not null;
comment on column public.store_subscriptions.setup_fee_status is
  'none: não pediu; pending: pediu e falta pagar; paid: paga; waived: dispensada pela Central.';

create table public.platform_secrets (
  name text primary key
    constraint platform_secrets_name check (name in ('pagarme_secret_key', 'pagarme_webhook_secret')),
  value text not null,
  updated_at timestamptz not null default now()
);
comment on table public.platform_secrets is 'Segredos da plataforma. Só o servidor (service_role) lê e grava.';

create table public.billing_events (
  id text primary key,
  type text not null,
  subscription_id text,
  store_id uuid references public.stores(id) on delete set null,
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table public.billing_checkouts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null constraint billing_checkouts_kind check (kind in ('setup', 'subscription')),
  plan_id uuid references public.plans(id) on delete set null,
  provider_link_id text not null,
  url text not null,
  created_at timestamptz not null default now()
);
create index billing_checkouts_recent on public.billing_checkouts (store_id, kind, created_at desc);

alter table public.platform_secrets enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_checkouts enable row level security;
revoke all on table public.platform_secrets, public.billing_events, public.billing_checkouts
  from anon, authenticated;
grant all on table public.platform_secrets, public.billing_events, public.billing_checkouts to service_role;

-- Cadastro com a opção de implantação.
drop function public.create_my_store(text, text, uuid);
create function public.create_my_store(p_name text, p_slug text, p_plan uuid, p_setup boolean default false)
    returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid; v_trial integer; v_fee numeric(10,2);
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para criar a loja.' using errcode = '42501';
  end if;
  -- Uma loja por conta no cadastro (mais lojas, só pela Central).
  if exists (select 1 from public.store_members where user_id = auth.uid()) then
    raise exception 'Esta conta já administra uma loja.' using errcode = '23505';
  end if;
  select trial_days, setup_fee into v_trial, v_fee from public.plans where id = p_plan and is_active;
  if v_trial is null then
    raise exception 'Escolha um plano válido.' using errcode = '22023';
  end if;
  if not public.store_slug_available(p_slug) then
    raise exception 'Esse endereço não está disponível.' using errcode = '23505';
  end if;
  insert into public.stores (name, slug) values (btrim(p_name), p_slug) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, auth.uid(), 'owner');
  insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at, setup_fee_status, setup_fee_amount)
  values (v_store, p_plan, case when v_trial > 0 then 'trialing' else 'active' end,
          case when v_trial > 0 then now() + make_interval(days => v_trial) end,
          case when coalesce(p_setup, false) and v_fee > 0 then 'pending' else 'none' end,
          case when coalesce(p_setup, false) and v_fee > 0 then v_fee end)
  on conflict (store_id) do update set plan_id = excluded.plan_id, status = excluded.status,
    trial_ends_at = excluded.trial_ends_at, setup_fee_status = excluded.setup_fee_status,
    setup_fee_amount = excluded.setup_fee_amount;
  return v_store;
end $$;
revoke all on function public.create_my_store(text, text, uuid, boolean) from public;
grant execute on function public.create_my_store(text, text, uuid, boolean) to authenticated, service_role;

drop function public.my_store_plan();
create function public.my_store_plan()
    returns table(store_id uuid, store_name text, store_slug text, plan_name text,
                  price_monthly numeric, max_products integer, products integer,
                  subscription_status text, trial_ends_at timestamptz, current_period_end timestamptz,
                  setup_fee_status text, setup_fee_amount numeric, subscribed boolean,
                  next_billing_at timestamptz, card_brand text, card_last_digits text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select s.id, s.name, s.slug, p.name, p.price_monthly, p.max_products,
         (select count(*)::int from public.products pr where pr.store_id = s.id),
         sub.status, sub.trial_ends_at, sub.current_period_end,
         coalesce(sub.setup_fee_status, 'none'), sub.setup_fee_amount,
         sub.pagarme_subscription_id is not null and sub.status in ('active', 'past_due'),
         sub.next_billing_at, sub.card_brand, sub.card_last_digits
    from public.stores s
    left join public.store_subscriptions sub on sub.store_id = s.id
    left join public.plans p on p.id = sub.plan_id
   where s.id = public.my_admin_store_id()
     and public.is_store_admin(s.id)
$$;
revoke all on function public.my_store_plan() from public;
grant execute on function public.my_store_plan() to authenticated, service_role;

drop function public.platform_stores_overview();
create function public.platform_stores_overview()
    returns table(id uuid, slug text, name text, status text, created_at timestamptz,
                  products integer, published_products integer, paid_orders integer,
                  paid_total numeric, members jsonb, domains text[],
                  plan_id uuid, plan_name text, subscription_status text,
                  trial_ends_at timestamptz, current_period_end timestamptz,
                  pending_domains text[], setup_fee_status text, subscribed boolean)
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
              from public.store_domains d where d.store_id = s.id and d.verified_at is null), '{}'),
    coalesce(sub.setup_fee_status, 'none'),
    coalesce(sub.pagarme_subscription_id is not null, false)
  from public.stores s
  left join public.store_subscriptions sub on sub.store_id = s.id
  left join public.plans pl on pl.id = sub.plan_id
  order by s.created_at;
end $$;
revoke all on function public.platform_stores_overview() from public;
grant execute on function public.platform_stores_overview() to authenticated, service_role;

commit;
