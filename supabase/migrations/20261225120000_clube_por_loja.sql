-- Clube de pontos por loja: cada loja cujo plano inclui o Clube (plans.allow_loyalty, o Venda+)
-- tem as próprias regras, e os pontos de um cliente valem só na loja onde ele comprou.
-- - loyalty_settings: uma linha por loja (chave store_id). A da Bewê continua a mesma.
--   Loja sem linha ainda = Clube desligado, com as regras padrão (o lojista liga no painel).
--   A coluna antiga "id" fica só na linha da Bewê, para o código anterior seguir funcionando
--   até a publicação; pode ser removida depois.
-- - store_features(loja).loyalty passa a vir do plano (a Bewê sempre tem).
-- - Saldo, cotação, resgate, vencimento, ajuste manual e números do programa recebem a loja.
--   O parâmetro p_store tem a Bewê como padrão, para o código anterior seguir funcionando.
-- - Pedido pago só gera pontos se a loja tem o Clube; estorno e devolução de pontos usados
--   valem sempre (mesmo que a loja tenha mudado de plano depois).
begin;

-- Regras por loja ------------------------------------------------------------------------
alter table public.loyalty_settings drop constraint loyalty_settings_pkey;
alter table public.loyalty_settings drop constraint loyalty_settings_id_check;
alter table public.loyalty_settings alter column id drop not null;
alter table public.loyalty_settings alter column id drop default;
alter table public.loyalty_settings add primary key (store_id);
comment on column public.loyalty_settings.id is 'Legado (programa único da Bewê). Não usar.';

-- O plano diz se a loja tem o Clube; a Bewê (loja nº 1) sempre tem.
create or replace function public.store_features(p_store uuid)
    returns table(templates boolean, loyalty boolean, template text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(p.allow_templates, false) or s.id = '00000000-0000-4000-8000-000000000001',
         coalesce(p.allow_loyalty, false) or s.id = '00000000-0000-4000-8000-000000000001',
         case when coalesce(p.allow_templates, false) or s.id = '00000000-0000-4000-8000-000000000001'
              then s.template else 'classico' end
    from public.stores s
    left join public.store_subscriptions sub on sub.store_id = s.id
    left join public.plans p on p.id = sub.plan_id
   where s.id = p_store
$$;

create function public.store_has_loyalty(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select coalesce((select f.loyalty from public.store_features(p_store) f), false) $$;
revoke all on function public.store_has_loyalty(uuid) from public;
grant execute on function public.store_has_loyalty(uuid) to anon, authenticated, service_role;

/* Regras do Clube da loja. Sem linha: desligado, com os valores padrão da tabela. */
create function public.loyalty_store_settings(p_store uuid) returns public.loyalty_settings
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare s public.loyalty_settings;
begin
  select * into s from public.loyalty_settings where store_id = p_store;
  if not found then
    s.store_id := p_store;
    s.enabled := false;
    s.points_per_real := 1;
    s.real_per_100_points := 1.00;
    s.max_redeem_pct := 20;
    s.min_redeem_points := 100;
    s.grace_days := 7;
    s.expiry_months := 12;
    s.updated_at := now();
  end if;
  return s;
end $$;
revoke all on function public.loyalty_store_settings(uuid) from public;
grant execute on function public.loyalty_store_settings(uuid) to service_role;

create index loyalty_ledger_store_lots_idx on public.loyalty_points_ledger (store_id, user_id, expires_at)
  where remaining > 0;

-- Funções do saldo, agora por loja ---------------------------------------------------------
drop function public.loyalty_balance(uuid);
drop function public.loyalty_max_redeem(uuid, numeric);
drop function public.loyalty_expire_points(uuid);
drop function public.loyalty_customers_summary();
drop function public.loyalty_program_stats();
drop function public.admin_adjust_loyalty_points(uuid, integer, text, uuid);

create function public.loyalty_expire_points(p_user_id uuid,
    p_store uuid default '00000000-0000-4000-8000-000000000001') returns integer
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare lot record; v_count integer := 0;
begin
  for lot in
    select id, remaining from public.loyalty_points_ledger
     where user_id = p_user_id and store_id = p_store and remaining > 0 and expires_at <= now()
     for update
  loop
    insert into public.loyalty_points_ledger (store_id, user_id, kind, points, idempotency_key, description)
    values (p_store, p_user_id, 'expire', -lot.remaining, 'loyalty:expire:' || lot.id || ':' || gen_random_uuid(), 'Pontos vencidos')
    on conflict (idempotency_key) do nothing;
    update public.loyalty_points_ledger set remaining = 0 where id = lot.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create function public.loyalty_balance(p_user_id uuid,
    p_store uuid default '00000000-0000-4000-8000-000000000001')
    returns table(available integer, pending integer, expiring_30d integer, next_expiry timestamptz)
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  perform public.loyalty_expire_points(p_user_id, p_store);
  return query
  select
    coalesce(sum(l.remaining) filter (where l.available_at <= now()), 0)::integer,
    coalesce(sum(l.remaining) filter (where l.available_at > now()), 0)::integer,
    coalesce(sum(l.remaining) filter (where l.available_at <= now() and l.expires_at <= now() + interval '30 days'), 0)::integer,
    min(l.expires_at) filter (where l.available_at <= now())
  from public.loyalty_points_ledger l
  where l.user_id = p_user_id and l.store_id = p_store and l.remaining > 0;
end $$;

create function public.loyalty_max_redeem(p_user_id uuid, p_products_total numeric,
    p_store uuid default '00000000-0000-4000-8000-000000000001')
    returns table(max_points integer, max_discount numeric, available integer, eligible boolean)
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare s public.loyalty_settings; v_available integer; v_cap integer; v_points integer;
begin
  s := public.loyalty_store_settings(p_store);
  select b.available into v_available from public.loyalty_balance(p_user_id, p_store) b;
  if not s.enabled or not public.store_has_loyalty(p_store) then
    return query select 0, 0::numeric, coalesce(v_available, 0), false; return;
  end if;
  v_cap := floor(floor(greatest(coalesce(p_products_total, 0), 0) * s.max_redeem_pct) / s.real_per_100_points);
  v_points := least(coalesce(v_available, 0), v_cap);
  if v_points < s.min_redeem_points then v_points := 0; end if;
  return query select v_points, floor(v_points * s.real_per_100_points) / 100, coalesce(v_available, 0), true;
end $$;

create or replace function public.apply_loyalty_redemption(p_order_id uuid, p_user_id uuid, p_points integer)
    returns table(points_used integer, discount numeric)
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $_$
declare
  s public.loyalty_settings;
  o public.orders;
  v_subtotal numeric(12,2);
  v_available integer;
  v_cap integer;
  v_use integer;
  v_discount numeric(12,2);
  v_redeem_id uuid;
  v_left integer;
  v_take integer;
  v_items_total numeric(12,2);
  v_share numeric(12,2);
  v_given numeric(12,2) := 0;
  v_count integer;
  v_i integer := 0;
  lot record;
  it record;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.user_id <> p_user_id then raise exception 'LOY_ORDER_NOT_FOUND'; end if;
  if o.loyalty_points_used > 0 then return query select o.loyalty_points_used, o.loyalty_discount_amount; return; end if;
  if coalesce(p_points, 0) <= 0 then return query select 0, 0::numeric; return; end if;
  if o.status <> 'pending_payment' then raise exception 'LOY_ORDER_CLOSED'; end if;
  -- Regras e pontos são os da loja do pedido.
  s := public.loyalty_store_settings(o.store_id);
  if not s.enabled or not public.store_has_loyalty(o.store_id) then raise exception 'LOY_DISABLED'; end if;

  perform pg_advisory_xact_lock(hashtextextended('loyalty:' || o.store_id::text || ':' || p_user_id::text, 0));
  perform public.loyalty_expire_points(p_user_id, o.store_id);
  v_subtotal := o.total - coalesce(o.shipping_amount, 0);
  select coalesce(sum(remaining), 0) into v_available from public.loyalty_points_ledger
   where user_id = p_user_id and store_id = o.store_id and remaining > 0 and available_at <= now() and expires_at > now();
  v_cap := floor(floor(greatest(v_subtotal, 0) * s.max_redeem_pct) / s.real_per_100_points);
  v_use := least(p_points, v_available, v_cap);
  if v_use < s.min_redeem_points then raise exception 'LOY_BELOW_MINIMUM'; end if;
  v_discount := floor(v_use * s.real_per_100_points) / 100;
  if v_discount <= 0 then raise exception 'LOY_BELOW_MINIMUM'; end if;

  insert into public.loyalty_points_ledger (store_id, user_id, kind, points, order_id, idempotency_key, description)
  values (o.store_id, p_user_id, 'redeem', -v_use, o.id, 'loyalty:redeem:' || o.id,
          'Desconto de R$ ' || to_char(v_discount, 'FM999G999G990D00') || ' no pedido ' || upper(left(o.id::text, 8)))
  returning id into v_redeem_id;

  -- Consome primeiro os lotes que vencem antes (só os desta loja).
  v_left := v_use;
  for lot in
    select id, remaining from public.loyalty_points_ledger
     where user_id = p_user_id and store_id = o.store_id and remaining > 0 and available_at <= now() and expires_at > now()
     order by expires_at, created_at for update
  loop
    exit when v_left <= 0;
    v_take := least(lot.remaining, v_left);
    update public.loyalty_points_ledger set remaining = remaining - v_take where id = lot.id;
    insert into public.loyalty_redemption_allocations (redeem_id, lot_id, points) values (v_redeem_id, lot.id, v_take);
    v_left := v_left - v_take;
  end loop;

  -- Distribui o desconto entre os itens, proporcional ao valor de cada um; o último fica com o arredondamento.
  select coalesce(sum(coalesce(line_total, unit_price * qty)), 0), count(*) into v_items_total, v_count
    from public.order_items where order_id = o.id;
  for it in
    select ctid, coalesce(line_total, unit_price * qty) as line, qty from public.order_items
     where order_id = o.id order by coalesce(line_total, unit_price * qty) desc, product_id
  loop
    v_i := v_i + 1;
    v_share := case when v_i = v_count then v_discount - v_given else round(v_discount * it.line / v_items_total, 2) end;
    if it.line - v_share < 0.01 then raise exception 'LOY_BELOW_MINIMUM'; end if;
    update public.order_items set line_total = it.line - v_share, unit_price = round((it.line - v_share) / it.qty, 2)
     where ctid = it.ctid;
    v_given := v_given + v_share;
  end loop;

  update public.orders set
    total = total - v_discount,
    loyalty_points_used = v_use,
    loyalty_discount_amount = v_discount,
    updated_at = now()
  where id = o.id;
  return query select v_use, v_discount;
end $_$;

create or replace function public.loyalty_on_order_status() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  s public.loyalty_settings;
  v_points integer;
  v_lot public.loyalty_points_ledger;
  v_refund integer;
  v_redeem_id uuid;
  a record;
begin
  if new.status is not distinct from old.status then return new; end if;

  -- 1. Pago: cria o lote de pontos do cliente, só se a loja do pedido tem o Clube ligado.
  if new.status = 'paid' and public.store_has_loyalty(new.store_id) then
    s := public.loyalty_store_settings(new.store_id);
    if s.enabled then
      v_points := floor(greatest(new.total - coalesce(new.shipping_amount, 0), 0) * s.points_per_real);
      if v_points > 0 then
        insert into public.loyalty_points_ledger (store_id, user_id, kind, points, order_id, idempotency_key, available_at, expires_at, remaining, description)
        values (new.store_id, new.user_id, 'earn', v_points, new.id, 'loyalty:earn:' || new.id,
                now() + make_interval(days => s.grace_days),
                now() + make_interval(days => s.grace_days) + make_interval(months => s.expiry_months),
                v_points, 'Compra do pedido ' || upper(left(new.id::text, 8)))
        on conflict (idempotency_key) do nothing;
      end if;
    end if;
  end if;

  -- 2. Deixou de estar pago (estorno, contestação): retira o que ainda resta do lote daquele pedido.
  if old.status = 'paid' and new.status <> 'paid' then
    select * into v_lot from public.loyalty_points_ledger where idempotency_key = 'loyalty:earn:' || new.id for update;
    if found and v_lot.remaining > 0 then
      insert into public.loyalty_points_ledger (store_id, user_id, kind, points, order_id, idempotency_key, description)
      values (v_lot.store_id, v_lot.user_id, 'reversal', -v_lot.remaining, new.id, 'loyalty:reversal:' || new.id,
              'Estorno do pedido ' || upper(left(new.id::text, 8)))
      on conflict (idempotency_key) do nothing;
      update public.loyalty_points_ledger set remaining = 0 where id = v_lot.id;
    end if;
  end if;

  -- 3. Pedido que usou pontos foi recusado, cancelado ou estornado: os pontos voltam para os lotes de origem.
  if new.loyalty_points_used > 0 and new.status in ('rejected','cancelled','refunded','refund_required') then
    select id into v_redeem_id from public.loyalty_points_ledger where idempotency_key = 'loyalty:redeem:' || new.id;
    if found then
      v_refund := 0;
      for a in select lot_id, points from public.loyalty_redemption_allocations where redeem_id = v_redeem_id and not refunded for update loop
        update public.loyalty_points_ledger set remaining = remaining + a.points where id = a.lot_id;
        v_refund := v_refund + a.points;
      end loop;
      update public.loyalty_redemption_allocations set refunded = true where redeem_id = v_redeem_id;
      if v_refund > 0 then
        insert into public.loyalty_points_ledger (store_id, user_id, kind, points, order_id, idempotency_key, description)
        values (new.store_id, new.user_id, 'redeem_refund', v_refund, new.id, 'loyalty:redeem-refund:' || new.id,
                'Pontos devolvidos do pedido ' || upper(left(new.id::text, 8)))
        on conflict (idempotency_key) do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;

-- Todas as lojas passam pelo gatilho; quem decide se ganha pontos é a função acima.
drop trigger orders_loyalty_points on public.orders;
create trigger orders_loyalty_points after update of status on public.orders
  for each row when (new.status is distinct from old.status)
  execute function public.loyalty_on_order_status();

create function public.loyalty_customers_summary(p_store uuid default '00000000-0000-4000-8000-000000000001')
    returns table(user_id uuid, email text, full_name text, available integer, pending integer,
      expiring_30d integer, earned bigint, redeemed bigint, expired bigint, adjusted bigint,
      last_activity timestamptz, next_expiry timestamptz)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select
    l.user_id,
    u.email::text,
    nullif(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
    coalesce(sum(l.remaining) filter (where l.remaining > 0 and l.available_at <= now() and l.expires_at > now()), 0)::integer,
    coalesce(sum(l.remaining) filter (where l.remaining > 0 and l.available_at > now()), 0)::integer,
    coalesce(sum(l.remaining) filter (where l.remaining > 0 and l.available_at <= now() and l.expires_at > now() and l.expires_at <= now() + interval '30 days'), 0)::integer,
    coalesce(sum(l.points) filter (where l.kind = 'earn'), 0),
    coalesce(-sum(l.points) filter (where l.kind = 'redeem'), 0) - coalesce(sum(l.points) filter (where l.kind = 'redeem_refund'), 0),
    coalesce(-sum(l.points) filter (where l.kind = 'expire'), 0),
    coalesce(sum(l.points) filter (where l.kind = 'adjust'), 0),
    max(l.created_at),
    min(l.expires_at) filter (where l.remaining > 0 and l.available_at <= now() and l.expires_at > now())
  from public.loyalty_points_ledger l
  join auth.users u on u.id = l.user_id
  where l.store_id = p_store
  group by l.user_id, u.email, u.raw_user_meta_data;
$$;

create function public.loyalty_program_stats(p_store uuid default '00000000-0000-4000-8000-000000000001')
    returns table(customers integer, issued bigint, redeemed bigint, expired bigint, available bigint,
      pending bigint, liability numeric)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select
    count(distinct user_id) filter (where kind = 'earn')::integer,
    coalesce(sum(points) filter (where kind = 'earn'), 0),
    coalesce(-sum(points) filter (where kind = 'redeem'), 0) - coalesce(sum(points) filter (where kind = 'redeem_refund'), 0),
    coalesce(-sum(points) filter (where kind = 'expire'), 0),
    coalesce(sum(remaining) filter (where remaining > 0 and available_at <= now() and expires_at > now()), 0),
    coalesce(sum(remaining) filter (where remaining > 0 and available_at > now()), 0),
    round(coalesce(sum(remaining) filter (where remaining > 0 and expires_at > now()), 0)
          * (public.loyalty_store_settings(p_store)).real_per_100_points / 100, 2)
  from public.loyalty_points_ledger
  where store_id = p_store;
$$;

/* Ajuste manual feito pela equipe da loja: só para quem já comprou ou tem pontos nesta loja. */
create function public.admin_adjust_loyalty_points(p_user_id uuid, p_points integer, p_reason text,
    p_admin_id uuid, p_store uuid default '00000000-0000-4000-8000-000000000001')
    returns public.loyalty_points_ledger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  s public.loyalty_settings;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
  v_entry public.loyalty_points_ledger;
  v_available integer;
  v_left integer;
  v_take integer;
  lot record;
begin
  if v_reason is null then raise exception 'LOY_REASON_REQUIRED'; end if;
  if p_points is null or p_points = 0 or abs(p_points) > 10000000 then raise exception 'LOY_INVALID_POINTS'; end if;
  if not exists (select 1 from public.orders where user_id = p_user_id and store_id = p_store)
     and not exists (select 1 from public.loyalty_points_ledger where user_id = p_user_id and store_id = p_store) then
    raise exception 'LOY_CUSTOMER_NOT_FOUND';
  end if;
  s := public.loyalty_store_settings(p_store);
  -- Serializa movimentos do mesmo cliente na mesma loja.
  perform pg_advisory_xact_lock(hashtextextended('loyalty:' || p_store::text || ':' || p_user_id::text, 0));
  perform public.loyalty_expire_points(p_user_id, p_store);

  if p_points > 0 then
    insert into public.loyalty_points_ledger (store_id, user_id, kind, points, idempotency_key, available_at, expires_at, remaining, description, created_by)
    values (p_store, p_user_id, 'adjust', p_points, 'loyalty:adjust:' || gen_random_uuid(), now(),
            now() + make_interval(months => coalesce(s.expiry_months, 12)), p_points, v_reason, p_admin_id)
    returning * into v_entry;
  else
    select coalesce(sum(remaining), 0) into v_available from public.loyalty_points_ledger
     where user_id = p_user_id and store_id = p_store and remaining > 0 and available_at <= now() and expires_at > now();
    if v_available < -p_points then raise exception 'LOY_INSUFFICIENT'; end if;
    v_left := -p_points;
    for lot in
      select id, remaining from public.loyalty_points_ledger
       where user_id = p_user_id and store_id = p_store and remaining > 0 and available_at <= now() and expires_at > now()
       order by expires_at, created_at for update
    loop
      exit when v_left <= 0;
      v_take := least(lot.remaining, v_left);
      update public.loyalty_points_ledger set remaining = remaining - v_take where id = lot.id;
      v_left := v_left - v_take;
    end loop;
    insert into public.loyalty_points_ledger (store_id, user_id, kind, points, idempotency_key, description, created_by)
    values (p_store, p_user_id, 'adjust', p_points, 'loyalty:adjust:' || gen_random_uuid(), v_reason, p_admin_id)
    returning * into v_entry;
  end if;
  return v_entry;
end $$;

-- Só o servidor (service_role) chama as funções do programa.
do $$
declare f text;
begin
  foreach f in array array[
    'loyalty_expire_points(uuid, uuid)', 'loyalty_balance(uuid, uuid)',
    'loyalty_max_redeem(uuid, numeric, uuid)', 'loyalty_customers_summary(uuid)',
    'loyalty_program_stats(uuid)', 'admin_adjust_loyalty_points(uuid, integer, text, uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

commit;
