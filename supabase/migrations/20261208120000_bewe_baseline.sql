-- Bewe Acessórios: schema inicial do banco (Supabase).
-- Consolida o histórico de migrations herdado da loja base, já sem afiliados e sem revenda.
-- Aplicar UMA vez, num projeto Supabase novo e vazio.

begin;

set local check_function_bodies = false;
set local search_path = '';

CREATE TYPE public.app_role AS ENUM (
    'admin'
);

CREATE TYPE public.order_status AS ENUM (
    'pending_payment',
    'paid',
    'rejected',
    'cancelled',
    'refund_required',
    'refunded'
);

CREATE TABLE public.loyalty_points_ledger (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    points integer NOT NULL,
    order_id uuid,
    idempotency_key text NOT NULL,
    available_at timestamp with time zone,
    expires_at timestamp with time zone,
    remaining integer,
    description text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT loyalty_points_ledger_kind_check CHECK ((kind = ANY (ARRAY['earn'::text, 'redeem'::text, 'redeem_refund'::text, 'reversal'::text, 'expire'::text, 'adjust'::text]))),
    CONSTRAINT loyalty_points_ledger_points_check CHECK ((points <> 0)),
    CONSTRAINT loyalty_points_ledger_remaining_check CHECK (((remaining IS NULL) OR (remaining >= 0)))
);

CREATE FUNCTION public.admin_adjust_loyalty_points(p_user_id uuid, p_points integer, p_reason text, p_admin_id uuid) RETURNS public.loyalty_points_ledger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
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
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'LOY_CUSTOMER_NOT_FOUND'; end if;
  select * into s from public.loyalty_settings where id = true;
  -- Serializa movimentos do mesmo cliente.
  perform pg_advisory_xact_lock(hashtextextended('loyalty:' || p_user_id::text, 0));
  perform public.loyalty_expire_points(p_user_id);

  if p_points > 0 then
    insert into public.loyalty_points_ledger (user_id, kind, points, idempotency_key, available_at, expires_at, remaining, description, created_by)
    values (p_user_id, 'adjust', p_points, 'loyalty:adjust:' || gen_random_uuid(), now(),
            now() + make_interval(months => coalesce(s.expiry_months, 12)), p_points, v_reason, p_admin_id)
    returning * into v_entry;
  else
    select coalesce(sum(remaining), 0) into v_available from public.loyalty_points_ledger
     where user_id = p_user_id and remaining > 0 and available_at <= now() and expires_at > now();
    if v_available < -p_points then raise exception 'LOY_INSUFFICIENT'; end if;
    v_left := -p_points;
    for lot in
      select id, remaining from public.loyalty_points_ledger
       where user_id = p_user_id and remaining > 0 and available_at <= now() and expires_at > now()
       order by expires_at, created_at for update
    loop
      exit when v_left <= 0;
      v_take := least(lot.remaining, v_left);
      update public.loyalty_points_ledger set remaining = remaining - v_take where id = lot.id;
      v_left := v_left - v_take;
    end loop;
    insert into public.loyalty_points_ledger (user_id, kind, points, idempotency_key, description, created_by)
    values (p_user_id, 'adjust', p_points, 'loyalty:adjust:' || gen_random_uuid(), v_reason, p_admin_id)
    returning * into v_entry;
  end if;
  return v_entry;
end $$;

CREATE FUNCTION public.admin_save_product(p_id uuid, p_name text, p_brand text, p_sku text, p_category text, p_description text, p_status text, p_customer_price numeric, p_image_url text, p_weight_kg numeric, p_height_cm numeric, p_width_cm numeric, p_length_cm numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.has_role('admin'::public.app_role) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) = 0 then raise exception 'Informe o nome do produto' using errcode = '22023'; end if;
  if p_status not in ('draft', 'published') then raise exception 'Status inválido' using errcode = '22023'; end if;
  if p_customer_price is not null and p_customer_price < 0 then raise exception 'Preço ao cliente inválido' using errcode = '22023'; end if;
  if p_image_url is not null and p_image_url !~ '^https://' then raise exception 'A imagem precisa usar HTTPS' using errcode = '22023'; end if;
  if p_weight_kg is not null and p_weight_kg <= 0 then raise exception 'Peso deve ser maior que zero' using errcode = '22023'; end if;
  if p_height_cm is not null and p_height_cm <= 0 then raise exception 'Altura deve ser maior que zero' using errcode = '22023'; end if;
  if p_width_cm is not null and p_width_cm <= 0 then raise exception 'Largura deve ser maior que zero' using errcode = '22023'; end if;
  if p_length_cm is not null and p_length_cm <= 0 then raise exception 'Comprimento deve ser maior que zero' using errcode = '22023'; end if;

  if p_id is null then
    insert into public.products(name, brand, sku, category, description, status, weight_kg, height_cm, width_cm, length_cm)
    values (btrim(p_name), coalesce(btrim(p_brand), ''), nullif(btrim(p_sku), ''), nullif(btrim(p_category), ''), nullif(btrim(p_description), ''), p_status, p_weight_kg, p_height_cm, p_width_cm, p_length_cm)
    returning id into v_id;
  else
    update public.products set name = btrim(p_name), brand = coalesce(btrim(p_brand), ''), sku = nullif(btrim(p_sku), ''),
      category = nullif(btrim(p_category), ''), description = nullif(btrim(p_description), ''), status = p_status,
      weight_kg = p_weight_kg, height_cm = p_height_cm, width_cm = p_width_cm, length_cm = p_length_cm,
      row_version = row_version + 1, updated_at = now()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Produto não encontrado' using errcode = 'P0002'; end if;
  end if;

  insert into public.product_prices(product_id, currency, customer_price, updated_at)
  values (v_id, 'BRL', p_customer_price, now())
  on conflict (product_id) do update set customer_price = excluded.customer_price, updated_at = now();

  delete from public.product_images where product_id = v_id;
  if p_image_url is not null and btrim(p_image_url) <> '' then
    insert into public.product_images(product_id, url, position) values (v_id, btrim(p_image_url), 0);
  end if;
  return v_id;
end;
$$;

CREATE FUNCTION public.apply_loyalty_redemption(p_order_id uuid, p_user_id uuid, p_points integer) RETURNS TABLE(points_used integer, discount numeric)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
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
  select * into s from public.loyalty_settings where id = true;
  if not found or not s.enabled then raise exception 'LOY_DISABLED'; end if;

  perform public.loyalty_expire_points(p_user_id);
  v_subtotal := o.total - coalesce(o.shipping_amount, 0);
  select coalesce(sum(remaining), 0) into v_available from public.loyalty_points_ledger
   where user_id = p_user_id and remaining > 0 and available_at <= now() and expires_at > now();
  v_cap := floor(floor(greatest(v_subtotal, 0) * s.max_redeem_pct) / s.real_per_100_points);
  v_use := least(p_points, v_available, v_cap);
  if v_use < s.min_redeem_points then raise exception 'LOY_BELOW_MINIMUM'; end if;
  v_discount := floor(v_use * s.real_per_100_points) / 100;
  if v_discount <= 0 then raise exception 'LOY_BELOW_MINIMUM'; end if;

  insert into public.loyalty_points_ledger (user_id, kind, points, order_id, idempotency_key, description)
  values (p_user_id, 'redeem', -v_use, o.id, 'loyalty:redeem:' || o.id,
          'Desconto de R$ ' || to_char(v_discount, 'FM999G999G990D00') || ' no pedido ' || upper(left(o.id::text, 8)))
  returning id into v_redeem_id;

  -- Consome primeiro os lotes que vencem antes.
  v_left := v_use;
  for lot in
    select id, remaining from public.loyalty_points_ledger
     where user_id = p_user_id and remaining > 0 and available_at <= now() and expires_at > now()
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

CREATE FUNCTION public.apply_payment_status(p_order_id uuid, p_provider text, p_charge_id text, p_status text, p_event_id text, p_amount numeric) RETURNS public.order_status
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare o public.orders; r record; v_new public.order_status; v_event bigint; v_short boolean := false;
begin
  v_new := case p_status
    when 'paid' then 'paid' when 'failed' then 'rejected' when 'canceled' then 'cancelled'
    when 'refunded' then 'refunded' when 'chargedback' then 'refunded' when 'pending' then 'pending_payment'
    else null end;
  if v_new is null then raise exception 'status inválido' using errcode = '22023'; end if;

  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'pedido não encontrado' using errcode = 'P0002'; end if;
  if o.provider_charge_id is not null and o.provider_charge_id <> p_charge_id then
    raise exception 'cobrança não pertence ao pedido' using errcode = '23514';
  end if;

  insert into public.payment_events (order_id, provider, provider_event_id, provider_charge_id, status)
    values (o.id, p_provider, p_event_id, p_charge_id, p_status)
    on conflict do nothing returning id into v_event;
  if v_event is null then return o.status; end if;  -- notificação repetida

  if v_new = 'paid' and p_amount is distinct from o.total then
    raise exception 'valor divergente' using errcode = '23514';
  end if;

  if v_new = 'paid' and o.status = 'pending_payment' then
    for r in
      select i.qty, p.stock_quantity from public.order_items i
      join public.products p on p.id = i.product_id
      where i.order_id = o.id order by p.id for update of p
    loop
      if r.stock_quantity is null or r.stock_quantity < r.qty then v_short := true; end if;
    end loop;
    if v_short then
      update public.orders set status = 'refund_required', refund_reason = 'estoque insuficiente',
        refund_idempotency_key = gen_random_uuid(), provider = p_provider, provider_charge_id = p_charge_id,
        updated_at = now() where id = o.id;
    else
      update public.products p set stock_quantity = p.stock_quantity - i.qty
        from public.order_items i where i.order_id = o.id and p.id = i.product_id;
      update public.orders set status = 'paid', stock_debited = true, provider = p_provider,
        provider_charge_id = p_charge_id, updated_at = now() where id = o.id;
    end if;
  elsif v_new = 'paid' and o.status in ('rejected','cancelled') then
    update public.orders set status = 'refund_required', refund_reason = 'pago após cancelamento',
      refund_idempotency_key = gen_random_uuid(), provider = p_provider, provider_charge_id = p_charge_id,
      updated_at = now() where id = o.id;
  elsif v_new = 'refunded' and o.status in ('paid','refund_required') then
    -- Só devolve estoque que foi de fato debitado, e uma única vez (stock_debited vira false).
    if o.stock_debited then
      update public.products p set stock_quantity = p.stock_quantity + i.qty
        from public.order_items i where i.order_id = o.id and p.id = i.product_id and p.stock_quantity is not null;
    end if;
    update public.orders set status = 'refunded', stock_debited = false, refund_locked_until = null,
      refund_last_error = null, updated_at = now() where id = o.id;
  elsif v_new in ('rejected','cancelled') and o.status = 'pending_payment' then
    update public.orders set status = v_new, provider = p_provider, provider_charge_id = p_charge_id, updated_at = now() where id = o.id;
  end if;

  select status into v_new from public.orders where id = o.id;
  update public.payment_events set result = v_new where id = v_event;
  return v_new;
end $$;

CREATE FUNCTION public.claim_refund(p_lease_seconds integer DEFAULT 120) RETURNS TABLE(order_id uuid, provider_charge_id text, amount numeric, refund_idempotency_key uuid, attempt integer)
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if p_lease_seconds not between 10 and 3600 then raise exception 'lease inválido' using errcode = '22023'; end if;
  return query
  update public.orders o set refund_attempts = o.refund_attempts + 1,
    refund_locked_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
  where o.id = (
    select x.id from public.orders x
    where x.status = 'refund_required' and (x.refund_locked_until is null or x.refund_locked_until < now())
    order by x.updated_at limit 1 for update skip locked)
  returning o.id, o.provider_charge_id, o.total, o.refund_idempotency_key, o.refund_attempts;
end $$;

CREATE FUNCTION public.confirm_sale_stock(p_items jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare r record;
begin
  if not public.has_role('admin') then
    raise exception 'acesso restrito' using errcode = '42501';
  end if;
  for r in
    select (e->>'product_id')::uuid as id, (e->>'qty')::int as qty
    from jsonb_array_elements(p_items) e order by 1
  loop
    if r.qty is null or r.qty < 1 then
      raise exception 'quantidade inválida' using errcode = '22023';
    end if;
    update public.products
       set stock_quantity = stock_quantity - r.qty
     where id = r.id and stock_quantity is not null and stock_quantity >= r.qty;
    if not found then
      raise exception 'estoque insuficiente para %', r.id using errcode = '23514';
    end if;
  end loop;
end $$;

CREATE FUNCTION public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_id uuid;
  v_total numeric(12,2) := 0;
  v_base_price numeric(12,2);
  v_line_total numeric(12,2);
  r record;
begin
  select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'itens inválidos' using errcode = '22023';
  end if;
  insert into public.orders (user_id, idempotency_key, total) values (p_user_id, p_idempotency_key, 0.01)
    on conflict (user_id, idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
    return v_id;
  end if;

  for r in
    select p.id, p.name, pr.customer_price, p.stock_quantity,
      (e->>'qty')::integer as qty
    from jsonb_array_elements(p_items) e
    join public.products p on p.id = (e->>'product_id')::uuid and p.status = 'published'
    join public.product_prices pr on pr.product_id = p.id
    order by p.id
  loop
    if r.qty is null or r.qty < 1 then raise exception 'quantidade inválida' using errcode = '22023'; end if;
    if r.stock_quantity is null or r.stock_quantity < r.qty then
      raise exception 'estoque insuficiente para %', r.id using errcode = '23514';
    end if;
    v_base_price := r.customer_price;
    if v_base_price is null or v_base_price <= 0 then raise exception 'produto sem preço válido' using errcode = '23514'; end if;
    v_line_total := round(v_base_price * r.qty, 2);

    if v_line_total <= 0 then raise exception 'O desconto aplicado deixou o produto sem valor de cobrança.' using errcode = '23514'; end if;
    insert into public.order_items (order_id, product_id, name_snapshot, unit_price, qty, line_total)
      values (v_id, r.id, r.name, round(v_line_total / r.qty, 2), r.qty, v_line_total);
    v_total := v_total + v_line_total;
  end loop;

  if (select count(*) from public.order_items where order_id = v_id) <> jsonb_array_length(p_items) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  update public.orders set total = v_total + coalesce(shipping_amount, 0), updated_at = now() where id = v_id;
  return v_id;
end $$;

CREATE FUNCTION public.get_storefront_recent_sales() RETURNS TABLE(product_name text, city text, state text, purchased_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  select oi.name_snapshot, nullif(btrim(o.shipping_city), ''),
         nullif(upper(btrim(o.shipping_state::text)), ''), o.created_at
  from public.orders o join public.order_items oi on oi.order_id = o.id
  where o.status = 'paid' and o.created_at >= now() - interval '48 hours'
    and length(btrim(oi.name_snapshot)) > 0
  order by o.created_at desc limit 5;
$$;

COMMENT ON FUNCTION public.get_storefront_recent_sales() IS 'Retorna apenas nome do produto e localização aproximada de pedidos pagos recentes; nunca retorna dados pessoais do comprador.';

CREATE FUNCTION public.has_role(_role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    select auth.uid() is not null and exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role) $$;

CREATE FUNCTION public.is_valid_cnpj(_cnpj text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $_$
declare
  c text := regexp_replace(coalesce(_cnpj, ''), '\D', '', 'g');
  w1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  w2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  s int; r int; i int;
begin
  if length(c) <> 14 or c ~ '^(\d)\1+$' then return false; end if;
  s := 0;
  for i in 1..12 loop s := s + w1[i] * substr(c, i, 1)::int; end loop;
  r := s % 11;
  if (case when r < 2 then 0 else 11 - r end) <> substr(c, 13, 1)::int then return false; end if;
  s := 0;
  for i in 1..13 loop s := s + w2[i] * substr(c, i, 1)::int; end loop;
  r := s % 11;
  return (case when r < 2 then 0 else 11 - r end) = substr(c, 14, 1)::int;
end $_$;

CREATE FUNCTION public.loyalty_balance(p_user_id uuid) RETURNS TABLE(available integer, pending integer, expiring_30d integer, next_expiry timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  perform public.loyalty_expire_points(p_user_id);
  return query
  select
    coalesce(sum(remaining) filter (where available_at <= now()), 0)::integer,
    coalesce(sum(remaining) filter (where available_at > now()), 0)::integer,
    coalesce(sum(remaining) filter (where available_at <= now() and expires_at <= now() + interval '30 days'), 0)::integer,
    min(expires_at) filter (where available_at <= now())
  from public.loyalty_points_ledger
  where user_id = p_user_id and remaining > 0;
end $$;

CREATE FUNCTION public.loyalty_customers_summary() RETURNS TABLE(user_id uuid, email text, full_name text, available integer, pending integer, expiring_30d integer, earned bigint, redeemed bigint, expired bigint, adjusted bigint, last_activity timestamp with time zone, next_expiry timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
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
  group by l.user_id, u.email, u.raw_user_meta_data;
$$;

CREATE FUNCTION public.loyalty_expire_points(p_user_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare lot record; v_count integer := 0;
begin
  for lot in
    select id, remaining from public.loyalty_points_ledger
     where user_id = p_user_id and remaining > 0 and expires_at <= now()
     for update
  loop
    insert into public.loyalty_points_ledger (user_id, kind, points, idempotency_key, description)
    values (p_user_id, 'expire', -lot.remaining, 'loyalty:expire:' || lot.id || ':' || gen_random_uuid(), 'Pontos vencidos')
    on conflict (idempotency_key) do nothing;
    update public.loyalty_points_ledger set remaining = 0 where id = lot.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

CREATE FUNCTION public.loyalty_max_redeem(p_user_id uuid, p_products_total numeric) RETURNS TABLE(max_points integer, max_discount numeric, available integer, eligible boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare s public.loyalty_settings; v_available integer; v_cap integer; v_points integer;
begin
  select * into s from public.loyalty_settings where id = true;
  select b.available into v_available from public.loyalty_balance(p_user_id) b;
  if s.id is null or not s.enabled then
    return query select 0, 0::numeric, coalesce(v_available, 0), false; return;
  end if;
  v_cap := floor(floor(greatest(coalesce(p_products_total, 0), 0) * s.max_redeem_pct) / s.real_per_100_points);
  v_points := least(coalesce(v_available, 0), v_cap);
  if v_points < s.min_redeem_points then v_points := 0; end if;
  return query select v_points, floor(v_points * s.real_per_100_points) / 100, coalesce(v_available, 0), true;
end $$;

CREATE FUNCTION public.loyalty_on_order_status() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  s public.loyalty_settings;
  v_points integer;
  v_lot public.loyalty_points_ledger;
  v_refund integer;
  v_redeem_id uuid;
  a record;
begin
  if new.status is not distinct from old.status then return new; end if;
  select * into s from public.loyalty_settings where id = true;

  -- 1. Pago: cria o lote de pontos do cliente final.
  if new.status = 'paid' and s.id is not null and s.enabled then
    v_points := floor(greatest(new.total - coalesce(new.shipping_amount, 0), 0) * s.points_per_real);
    if v_points > 0 then
      insert into public.loyalty_points_ledger (user_id, kind, points, order_id, idempotency_key, available_at, expires_at, remaining, description)
      values (new.user_id, 'earn', v_points, new.id, 'loyalty:earn:' || new.id,
              now() + make_interval(days => s.grace_days),
              now() + make_interval(days => s.grace_days) + make_interval(months => s.expiry_months),
              v_points, 'Compra do pedido ' || upper(left(new.id::text, 8)))
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  -- 2. Deixou de estar pago (estorno, contestação): retira o que ainda resta do lote daquele pedido.
  if old.status = 'paid' and new.status <> 'paid' then
    select * into v_lot from public.loyalty_points_ledger where idempotency_key = 'loyalty:earn:' || new.id for update;
    if found and v_lot.remaining > 0 then
      insert into public.loyalty_points_ledger (user_id, kind, points, order_id, idempotency_key, description)
      values (v_lot.user_id, 'reversal', -v_lot.remaining, new.id, 'loyalty:reversal:' || new.id,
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
        insert into public.loyalty_points_ledger (user_id, kind, points, order_id, idempotency_key, description)
        values (new.user_id, 'redeem_refund', v_refund, new.id, 'loyalty:redeem-refund:' || new.id,
                'Pontos devolvidos do pedido ' || upper(left(new.id::text, 8)))
        on conflict (idempotency_key) do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;

CREATE FUNCTION public.loyalty_program_stats() RETURNS TABLE(customers integer, issued bigint, redeemed bigint, expired bigint, available bigint, pending bigint, liability numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  select
    count(distinct user_id) filter (where kind = 'earn')::integer,
    coalesce(sum(points) filter (where kind = 'earn'), 0),
    coalesce(-sum(points) filter (where kind = 'redeem'), 0) - coalesce(sum(points) filter (where kind = 'redeem_refund'), 0),
    coalesce(-sum(points) filter (where kind = 'expire'), 0),
    coalesce(sum(remaining) filter (where remaining > 0 and available_at <= now() and expires_at > now()), 0),
    coalesce(sum(remaining) filter (where remaining > 0 and available_at > now()), 0),
    round(coalesce(sum(remaining) filter (where remaining > 0 and expires_at > now()), 0)
          * (select real_per_100_points from public.loyalty_settings where id = true) / 100, 2)
  from public.loyalty_points_ledger;
$$;

CREATE FUNCTION public.record_refund_failure(p_order_id uuid, p_error text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  update public.orders set refund_locked_until = null, refund_last_error = left(coalesce(p_error,''), 500), updated_at = now()
   where id = p_order_id and status = 'refund_required';
end $$;

CREATE FUNCTION public.set_product_stock(p_id uuid, p_stock integer, p_confirmed boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if auth.uid() is null or not public.has_role('admin'::public.app_role) then
    raise exception 'Apenas administradores podem atualizar estoque.' using errcode = '42501';
  end if;
  if p_stock is not null and p_stock < 0 then
    raise exception 'Estoque negativo' using errcode = '22023';
  end if;
  if p_confirmed and (p_stock is null or p_stock <= 0) then
    raise exception 'Só é possível confirmar estoque com quantidade maior que zero.' using errcode = '23514';
  end if;
  update public.products
     set stock_quantity = p_stock,
         stock_confirmed = coalesce(p_confirmed, false)
   where id = p_id;
  if not found then raise exception 'Produto não encontrado' using errcode = 'P0002'; end if;
end $$;

CREATE FUNCTION public.set_stock_confirmation_mode(p_enabled boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if auth.uid() is null or not public.has_role('admin'::public.app_role) then
    raise exception 'Apenas administradores podem alterar esta configuração.' using errcode = '42501';
  end if;
  insert into public.platform_settings(setting_key, setting_value, updated_at, updated_by)
  values ('manual_stock_confirmation', jsonb_build_object('enabled', p_enabled), now(), auth.uid())
  on conflict (setting_key) do update
    set setting_value = excluded.setting_value, updated_at = now(), updated_by = auth.uid();
end $$;

CREATE FUNCTION public.touch_platform_company_profile() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

CREATE FUNCTION public.track_storefront_notification_event(p_notification_id uuid, p_event_type text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if p_event_type not in ('impression','click') then return false; end if;
  update public.storefront_notifications
  set impressions = impressions + case when p_event_type = 'impression' then 1 else 0 end,
      clicks = clicks + case when p_event_type = 'click' then 1 else 0 end,
      updated_at = now()
  where id = p_notification_id and is_active = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now());
  return found;
end;
$$;

CREATE TABLE public.admin_user_access_audit (
    id bigint NOT NULL,
    actor_user_id uuid,
    target_user_id uuid,
    action text NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_user_access_audit_action_check CHECK ((action = ANY (ARRAY['suspend'::text, 'reactivate'::text]))),
    CONSTRAINT admin_user_access_audit_reason_check CHECK (((length(btrim(reason)) >= 5) AND (length(btrim(reason)) <= 1000)))
);

ALTER TABLE public.admin_user_access_audit ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.admin_user_access_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.admin_user_permissions (
    user_id uuid NOT NULL,
    access_level text DEFAULT 'custom'::text NOT NULL,
    permissions jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_user_permissions_access_level_check CHECK ((access_level = ANY (ARRAY['admin_general'::text, 'operations'::text, 'custom'::text]))),
    CONSTRAINT admin_user_permissions_permissions_check CHECK ((jsonb_typeof(permissions) = 'object'::text))
);

COMMENT ON TABLE public.admin_user_permissions IS 'Permissões granulares dos administradores delegados. Gerenciada exclusivamente por API de servidor.';

CREATE TABLE public.homepage_hero_slides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    eyebrow text DEFAULT 'MCI Xpress'::text NOT NULL,
    title text NOT NULL,
    description text,
    image_url text NOT NULL,
    mobile_image_url text,
    button_label text DEFAULT 'Ver produtos'::text NOT NULL,
    button_url text DEFAULT '/catalogo'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    open_in_new_tab boolean DEFAULT false NOT NULL,
    is_mini_banner boolean DEFAULT false NOT NULL,
    CONSTRAINT homepage_hero_slides_button_url CHECK (((button_url ~~ '/%'::text) OR (button_url ~ '^https://'::text))),
    CONSTRAINT homepage_hero_slides_image_https CHECK ((image_url ~ '^https://'::text)),
    CONSTRAINT homepage_hero_slides_mobile_https CHECK (((mobile_image_url IS NULL) OR (mobile_image_url ~ '^https://'::text)))
);

CREATE TABLE public.loyalty_redemption_allocations (
    redeem_id uuid NOT NULL,
    lot_id uuid NOT NULL,
    points integer NOT NULL,
    refunded boolean DEFAULT false NOT NULL,
    CONSTRAINT loyalty_redemption_allocations_points_check CHECK ((points > 0))
);

CREATE TABLE public.loyalty_settings (
    id boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    points_per_real numeric(10,2) DEFAULT 1 NOT NULL,
    real_per_100_points numeric(10,2) DEFAULT 1.00 NOT NULL,
    max_redeem_pct numeric(5,2) DEFAULT 20 NOT NULL,
    min_redeem_points integer DEFAULT 100 NOT NULL,
    grace_days integer DEFAULT 7 NOT NULL,
    expiry_months integer DEFAULT 12 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT loyalty_settings_expiry_months_check CHECK (((expiry_months >= 1) AND (expiry_months <= 60))),
    CONSTRAINT loyalty_settings_grace_days_check CHECK (((grace_days >= 0) AND (grace_days <= 90))),
    CONSTRAINT loyalty_settings_id_check CHECK (id),
    CONSTRAINT loyalty_settings_max_redeem_pct_check CHECK (((max_redeem_pct > (0)::numeric) AND (max_redeem_pct <= (50)::numeric))),
    CONSTRAINT loyalty_settings_min_redeem_points_check CHECK ((min_redeem_points >= 1)),
    CONSTRAINT loyalty_settings_points_per_real_check CHECK ((points_per_real >= (0)::numeric)),
    CONSTRAINT loyalty_settings_real_per_100_points_check CHECK ((real_per_100_points > (0)::numeric))
);

CREATE TABLE public.marketing_coupons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    description text,
    discount_type text NOT NULL,
    discount_value numeric(12,2) NOT NULL,
    usage_limit integer,
    usage_count integer DEFAULT 0 NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    is_active boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marketing_coupons_code_check CHECK (((code = upper(code)) AND (code ~ '^[A-Z0-9_-]{3,40}$'::text))),
    CONSTRAINT marketing_coupons_discount_type_check CHECK ((discount_type = ANY (ARRAY['percentage'::text, 'fixed'::text]))),
    CONSTRAINT marketing_coupons_discount_value_check CHECK ((discount_value > (0)::numeric)),
    CONSTRAINT marketing_coupons_percentage CHECK (((discount_type <> 'percentage'::text) OR (discount_value <= (100)::numeric))),
    CONSTRAINT marketing_coupons_usage_count_check CHECK ((usage_count >= 0)),
    CONSTRAINT marketing_coupons_usage_limit_check CHECK (((usage_limit IS NULL) OR (usage_limit > 0))),
    CONSTRAINT marketing_coupons_valid_dates CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at)))
);

COMMENT ON TABLE public.marketing_coupons IS 'Cupons de desconto gerenciados pela Central Administrativa MCI Xpress. O checkout deve validar disponibilidade e limite no servidor.';

CREATE TABLE public.marketing_promotion_categories (
    promotion_id uuid NOT NULL,
    category text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marketing_promotion_categories_category_check CHECK (((length(TRIM(BOTH FROM category)) >= 1) AND (length(TRIM(BOTH FROM category)) <= 120)))
);

CREATE TABLE public.marketing_promotion_products (
    promotion_id uuid NOT NULL,
    product_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.marketing_promotions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    description text,
    discount_type text NOT NULL,
    discount_value numeric(12,2) NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    is_active boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    target_mode text DEFAULT 'all'::text NOT NULL,
    CONSTRAINT marketing_promotions_discount_type_check CHECK ((discount_type = ANY (ARRAY['percentage'::text, 'fixed'::text]))),
    CONSTRAINT marketing_promotions_discount_value_check CHECK ((discount_value > (0)::numeric)),
    CONSTRAINT marketing_promotions_percentage CHECK (((discount_type <> 'percentage'::text) OR (discount_value <= (100)::numeric))),
    CONSTRAINT marketing_promotions_target_mode_check CHECK ((target_mode = ANY (ARRAY['all'::text, 'products'::text, 'categories'::text]))),
    CONSTRAINT marketing_promotions_title_check CHECK (((length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 120))),
    CONSTRAINT marketing_promotions_valid_dates CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at)))
);

COMMENT ON TABLE public.marketing_promotions IS 'Campanhas promocionais gerenciadas pela Central Administrativa MCI Xpress.';

COMMENT ON COLUMN public.marketing_promotions.target_mode IS 'Define se a campanha abrange todos os produtos, produtos selecionados ou categorias selecionadas.';

CREATE TABLE public.order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    product_id uuid NOT NULL,
    name_snapshot text NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    qty integer NOT NULL,
    line_total numeric(12,2),
    CONSTRAINT order_items_line_total_check CHECK (((line_total IS NULL) OR (line_total > (0)::numeric))),
    CONSTRAINT order_items_qty_check CHECK (((qty >= 1) AND (qty <= 999))),
    CONSTRAINT order_items_unit_price_check CHECK ((unit_price > (0)::numeric))
);

COMMENT ON COLUMN public.order_items.line_total IS 'Total da linha calculado no banco (preço ao cliente; descontos de pontos aplicados depois).';

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    status public.order_status DEFAULT 'pending_payment'::public.order_status NOT NULL,
    currency text DEFAULT 'BRL'::text NOT NULL,
    total numeric(12,2) NOT NULL,
    stock_debited boolean DEFAULT false NOT NULL,
    provider text,
    provider_order_id text,
    provider_charge_id text,
    refund_reason text,
    refund_idempotency_key uuid,
    refund_attempts integer DEFAULT 0 NOT NULL,
    refund_locked_until timestamp with time zone,
    refund_last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    shipping_amount numeric(12,2) DEFAULT 0 NOT NULL,
    tax_amount numeric(12,2) DEFAULT 0 NOT NULL,
    coupon_discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    coupon_code text,
    provider_checkout_url text,
    provider_invoice_slug text,
    provider_transaction_nsu text,
    provider_capture_method text,
    provider_receipt_url text,
    payment_link_created_at timestamp with time zone,
    customer_name text,
    customer_document text,
    customer_email text,
    customer_phone text,
    shipping_cep text,
    shipping_street text,
    shipping_number text,
    shipping_complement text,
    shipping_district text,
    shipping_city text,
    shipping_state character(2),
    shipping_provider text,
    shipping_service text,
    shipping_quote_token text,
    pickup_contact_name text,
    pickup_contact_cpf text,
    pickup_vehicle_plate text,
    loyalty_points_used integer DEFAULT 0 NOT NULL,
    loyalty_discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT orders_check CHECK (((status <> 'refund_required'::public.order_status) OR ((refund_idempotency_key IS NOT NULL) AND (NOT stock_debited)))),
    CONSTRAINT orders_coupon_discount_amount_check CHECK ((coupon_discount_amount >= (0)::numeric)),
    CONSTRAINT orders_currency_check CHECK ((currency = 'BRL'::text)),
    CONSTRAINT orders_loyalty_discount_amount_check CHECK ((loyalty_discount_amount >= (0)::numeric)),
    CONSTRAINT orders_loyalty_points_used_check CHECK ((loyalty_points_used >= 0)),
    CONSTRAINT orders_pickup_authorization_complete CHECK (((shipping_provider IS DISTINCT FROM 'pickup'::text) OR ((NULLIF(btrim(pickup_contact_name), ''::text) IS NOT NULL) AND (pickup_contact_cpf ~ '^[0-9]{11}$'::text) AND (pickup_vehicle_plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$|^[A-Z]{3}[0-9]{4}$'::text)))),
    CONSTRAINT orders_refund_attempts_check CHECK ((refund_attempts >= 0)),
    CONSTRAINT orders_shipping_amount_check CHECK ((shipping_amount >= (0)::numeric)),
    CONSTRAINT orders_tax_amount_check CHECK ((tax_amount >= (0)::numeric)),
    CONSTRAINT orders_total_check CHECK ((total > (0)::numeric))
);

COMMENT ON COLUMN public.orders.provider_checkout_url IS 'URL hospedada do checkout InfinitePay; nunca contém API Key.';

COMMENT ON COLUMN public.orders.provider_invoice_slug IS 'Identificador da fatura InfinitePay usado em payment_check.';

COMMENT ON COLUMN public.orders.provider_transaction_nsu IS 'Identificador único da transação InfinitePay confirmado no servidor.';

COMMENT ON COLUMN public.orders.provider_capture_method IS 'Método confirmado pelo payment_check: pix ou credit_card.';

COMMENT ON COLUMN public.orders.provider_receipt_url IS 'URL do comprovante retornada pela InfinitePay.';

COMMENT ON COLUMN public.orders.customer_name IS 'Nome do comprador informado no checkout.';

COMMENT ON COLUMN public.orders.customer_document IS 'CPF/CNPJ informado no checkout; dado fiscal protegido pelas políticas de acesso ao pedido.';

COMMENT ON COLUMN public.orders.shipping_cep IS 'CEP de entrega informado no checkout.';

CREATE TABLE public.payment_events (
    id bigint NOT NULL,
    order_id uuid,
    provider text NOT NULL,
    provider_event_id text NOT NULL,
    provider_charge_id text NOT NULL,
    status text NOT NULL,
    result public.order_status,
    received_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE public.payment_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.payment_events_id_seq OWNED BY public.payment_events.id;

CREATE TABLE public.platform_company_profile (
    id smallint DEFAULT 1 NOT NULL,
    legal_name text DEFAULT ''::text NOT NULL,
    trade_name text DEFAULT 'MCI Xpress'::text NOT NULL,
    cnpj text DEFAULT ''::text NOT NULL,
    state_registration text DEFAULT ''::text NOT NULL,
    municipal_registration text DEFAULT ''::text NOT NULL,
    tax_regime text DEFAULT ''::text NOT NULL,
    address_postal_code text DEFAULT ''::text NOT NULL,
    address_street text DEFAULT ''::text NOT NULL,
    address_number text DEFAULT ''::text NOT NULL,
    address_complement text DEFAULT ''::text NOT NULL,
    address_district text DEFAULT ''::text NOT NULL,
    address_city text DEFAULT ''::text NOT NULL,
    address_state character(2) DEFAULT ''::bpchar NOT NULL,
    address_country text DEFAULT 'Brasil'::text NOT NULL,
    phone text DEFAULT ''::text NOT NULL,
    institutional_email text DEFAULT ''::text NOT NULL,
    website text DEFAULT ''::text NOT NULL,
    store_name text DEFAULT 'MCI Xpress'::text NOT NULL,
    store_support_email text DEFAULT ''::text NOT NULL,
    store_support_phone text DEFAULT ''::text NOT NULL,
    store_footer_text text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT platform_company_profile_id_check CHECK ((id = 1))
);

CREATE TABLE public.platform_settings (
    setting_key text NOT NULL,
    setting_value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);

CREATE TABLE public.product_images (
    id bigint NOT NULL,
    product_id uuid NOT NULL,
    url text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    CONSTRAINT product_images_position_check CHECK (("position" >= 0)),
    CONSTRAINT product_images_url_check CHECK (((url ~ '^https://'::text) AND (length(url) <= 2048)))
);

ALTER TABLE public.product_images ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.product_images_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.product_prices (
    product_id uuid NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    customer_price numeric(12,2),
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_prices_currency_check CHECK ((currency = 'BRL'::bpchar)),
    CONSTRAINT product_prices_customer_price_check CHECK (((customer_price IS NULL) OR (customer_price >= (0)::numeric)))
);

CREATE TABLE public.product_specs (
    id bigint NOT NULL,
    product_id uuid NOT NULL,
    label text NOT NULL,
    value text NOT NULL
);

ALTER TABLE public.product_specs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.product_specs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    brand text DEFAULT ''::text NOT NULL,
    sku text,
    category text,
    description text,
    status text DEFAULT 'draft'::text NOT NULL,
    row_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stock_quantity integer,
    weight_kg numeric(10,3),
    height_cm numeric(10,2),
    width_cm numeric(10,2),
    length_cm numeric(10,2),
    stock_confirmed boolean DEFAULT false NOT NULL,
    CONSTRAINT products_brand_check CHECK ((length(brand) <= 100)),
    CONSTRAINT products_height_cm_positive CHECK (((height_cm IS NULL) OR (height_cm > (0)::numeric))),
    CONSTRAINT products_length_cm_positive CHECK (((length_cm IS NULL) OR (length_cm > (0)::numeric))),
    CONSTRAINT products_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200))),
    CONSTRAINT products_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text]))),
    CONSTRAINT products_stock_quantity_check CHECK (((stock_quantity IS NULL) OR (stock_quantity >= 0))),
    CONSTRAINT products_weight_kg_positive CHECK (((weight_kg IS NULL) OR (weight_kg > (0)::numeric))),
    CONSTRAINT products_width_cm_positive CHECK (((width_cm IS NULL) OR (width_cm > (0)::numeric)))
);

CREATE TABLE public.shipping_provider_credentials (
    provider text NOT NULL,
    access_token_encrypted text NOT NULL,
    refresh_token_encrypted text NOT NULL,
    token_expires_at timestamp with time zone NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shipping_provider_credentials_provider_check CHECK ((provider = 'melhor_envio'::text))
);

CREATE TABLE public.storefront_notification_events (
    id bigint NOT NULL,
    notification_id uuid NOT NULL,
    event_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT storefront_notification_events_event_type_check CHECK ((event_type = ANY (ARRAY['impression'::text, 'click'::text])))
);

ALTER TABLE public.storefront_notification_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.storefront_notification_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.storefront_notification_settings (
    id boolean DEFAULT true NOT NULL,
    real_sales_enabled boolean DEFAULT false NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT storefront_notification_settings_id_check CHECK ((id = true))
);

CREATE TABLE public.storefront_notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    product_id uuid,
    product_name text,
    image_url text,
    cta_label text,
    cta_url text,
    audience text DEFAULT 'all'::text NOT NULL,
    interval_seconds integer DEFAULT 30 NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    is_active boolean DEFAULT false NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    impressions bigint DEFAULT 0 NOT NULL,
    clicks bigint DEFAULT 0 NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT storefront_notifications_audience_check CHECK ((audience = ANY (ARRAY['all'::text, 'visitors'::text, 'customers'::text]))),
    CONSTRAINT storefront_notifications_check CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at))),
    CONSTRAINT storefront_notifications_clicks_check CHECK ((clicks >= 0)),
    CONSTRAINT storefront_notifications_cta_label_check CHECK (((cta_label IS NULL) OR (length(cta_label) <= 40))),
    CONSTRAINT storefront_notifications_cta_url_check CHECK (((cta_url IS NULL) OR ((cta_url ~~ '/%'::text) OR (cta_url ~ '^https://'::text)))),
    CONSTRAINT storefront_notifications_image_url_check CHECK (((image_url IS NULL) OR ((image_url ~ '^https://'::text) AND (length(image_url) <= 2048)))),
    CONSTRAINT storefront_notifications_impressions_check CHECK ((impressions >= 0)),
    CONSTRAINT storefront_notifications_interval_seconds_check CHECK (((interval_seconds >= 15) AND (interval_seconds <= 180))),
    CONSTRAINT storefront_notifications_kind_check CHECK ((kind = ANY (ARRAY['promotion'::text, 'announcement'::text, 'product'::text, 'demo_purchase'::text]))),
    CONSTRAINT storefront_notifications_message_check CHECK (((length(btrim(message)) >= 2) AND (length(btrim(message)) <= 240))),
    CONSTRAINT storefront_notifications_title_check CHECK (((length(btrim(title)) >= 2) AND (length(btrim(title)) <= 100)))
);

COMMENT ON TABLE public.storefront_notifications IS 'Campanhas de notificações de conversão exibidas na loja. Mensagens demo_purchase devem ser identificadas como demonstração.';

CREATE TABLE public.storefront_webchat (
    id smallint DEFAULT 1 NOT NULL,
    provider text DEFAULT 'tendidesk'::text NOT NULL,
    embed_code text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT storefront_webchat_embed_code_check CHECK ((length(embed_code) <= 20000)),
    CONSTRAINT storefront_webchat_id_check CHECK ((id = 1)),
    CONSTRAINT storefront_webchat_provider_check CHECK (((length(btrim(provider)) >= 2) AND (length(btrim(provider)) <= 40)))
);

CREATE TABLE public.user_favorites (
    user_id uuid NOT NULL,
    product_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.user_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role public.app_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.payment_events ALTER COLUMN id SET DEFAULT nextval('public.payment_events_id_seq'::regclass);

ALTER TABLE ONLY public.admin_user_access_audit
    ADD CONSTRAINT admin_user_access_audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.admin_user_permissions
    ADD CONSTRAINT admin_user_permissions_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.homepage_hero_slides
    ADD CONSTRAINT homepage_hero_slides_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.loyalty_points_ledger
    ADD CONSTRAINT loyalty_points_ledger_idempotency_key_key UNIQUE (idempotency_key);

ALTER TABLE ONLY public.loyalty_points_ledger
    ADD CONSTRAINT loyalty_points_ledger_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.loyalty_redemption_allocations
    ADD CONSTRAINT loyalty_redemption_allocations_pkey PRIMARY KEY (redeem_id, lot_id);

ALTER TABLE ONLY public.loyalty_settings
    ADD CONSTRAINT loyalty_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.marketing_coupons
    ADD CONSTRAINT marketing_coupons_code_key UNIQUE (code);

ALTER TABLE ONLY public.marketing_coupons
    ADD CONSTRAINT marketing_coupons_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.marketing_promotion_categories
    ADD CONSTRAINT marketing_promotion_categories_pkey PRIMARY KEY (promotion_id, category);

ALTER TABLE ONLY public.marketing_promotion_products
    ADD CONSTRAINT marketing_promotion_products_pkey PRIMARY KEY (promotion_id, product_id);

ALTER TABLE ONLY public.marketing_promotions
    ADD CONSTRAINT marketing_promotions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_product_id_key UNIQUE (order_id, product_id);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_provider_provider_charge_id_key UNIQUE (provider, provider_charge_id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_idempotency_key_key UNIQUE (user_id, idempotency_key);

ALTER TABLE ONLY public.payment_events
    ADD CONSTRAINT payment_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_events
    ADD CONSTRAINT payment_events_provider_provider_event_id_status_key UNIQUE (provider, provider_event_id, status);

ALTER TABLE ONLY public.platform_company_profile
    ADD CONSTRAINT platform_company_profile_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_pkey PRIMARY KEY (setting_key);

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_position_key UNIQUE (product_id, "position");

ALTER TABLE ONLY public.product_prices
    ADD CONSTRAINT product_prices_pkey PRIMARY KEY (product_id);

ALTER TABLE ONLY public.product_specs
    ADD CONSTRAINT product_specs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shipping_provider_credentials
    ADD CONSTRAINT shipping_provider_credentials_pkey PRIMARY KEY (provider);

ALTER TABLE ONLY public.storefront_notification_events
    ADD CONSTRAINT storefront_notification_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.storefront_notification_settings
    ADD CONSTRAINT storefront_notification_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.storefront_notifications
    ADD CONSTRAINT storefront_notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.storefront_webchat
    ADD CONSTRAINT storefront_webchat_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_favorites
    ADD CONSTRAINT user_favorites_pkey PRIMARY KEY (user_id, product_id);

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);

CREATE INDEX admin_user_access_audit_actor_created_idx ON public.admin_user_access_audit USING btree (actor_user_id, created_at DESC);

CREATE INDEX admin_user_access_audit_target_created_idx ON public.admin_user_access_audit USING btree (target_user_id, created_at DESC);

CREATE INDEX homepage_hero_slides_public_order_idx ON public.homepage_hero_slides USING btree (is_active, sort_order);

CREATE INDEX loyalty_ledger_lots_idx ON public.loyalty_points_ledger USING btree (user_id, expires_at) WHERE (remaining > 0);

CREATE INDEX loyalty_ledger_order_idx ON public.loyalty_points_ledger USING btree (order_id) WHERE (order_id IS NOT NULL);

CREATE INDEX loyalty_ledger_user_idx ON public.loyalty_points_ledger USING btree (user_id, created_at DESC);

CREATE INDEX marketing_coupons_active_window_idx ON public.marketing_coupons USING btree (is_active, starts_at, ends_at);

CREATE UNIQUE INDEX marketing_coupons_code_upper_idx ON public.marketing_coupons USING btree (upper(code));

CREATE INDEX marketing_promotion_categories_category_idx ON public.marketing_promotion_categories USING btree (category);

CREATE INDEX marketing_promotion_products_product_idx ON public.marketing_promotion_products USING btree (product_id);

CREATE INDEX marketing_promotions_active_window_idx ON public.marketing_promotions USING btree (is_active, starts_at, ends_at);

CREATE UNIQUE INDEX orders_infinitepay_transaction_nsu_uq ON public.orders USING btree (provider_transaction_nsu) WHERE (provider_transaction_nsu IS NOT NULL);

CREATE UNIQUE INDEX products_sku_ci_uq ON public.products USING btree (upper(btrim(sku))) WHERE ((sku IS NOT NULL) AND (btrim(sku) <> ''::text));

CREATE INDEX products_status_name_idx ON public.products USING btree (status, name);

CREATE INDEX storefront_notification_events_notification_idx ON public.storefront_notification_events USING btree (notification_id, created_at DESC);

CREATE INDEX storefront_notifications_active_schedule_idx ON public.storefront_notifications USING btree (is_active, starts_at, ends_at, sort_order);

CREATE TRIGGER orders_loyalty_points AFTER UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.loyalty_on_order_status();

CREATE TRIGGER platform_company_profile_touch BEFORE UPDATE ON public.platform_company_profile FOR EACH ROW EXECUTE FUNCTION public.touch_platform_company_profile();

ALTER TABLE ONLY public.admin_user_access_audit
    ADD CONSTRAINT admin_user_access_audit_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.admin_user_access_audit
    ADD CONSTRAINT admin_user_access_audit_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.admin_user_permissions
    ADD CONSTRAINT admin_user_permissions_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.admin_user_permissions
    ADD CONSTRAINT admin_user_permissions_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.admin_user_permissions
    ADD CONSTRAINT admin_user_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.loyalty_points_ledger
    ADD CONSTRAINT loyalty_points_ledger_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.loyalty_points_ledger
    ADD CONSTRAINT loyalty_points_ledger_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.loyalty_points_ledger
    ADD CONSTRAINT loyalty_points_ledger_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.loyalty_redemption_allocations
    ADD CONSTRAINT loyalty_redemption_allocations_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.loyalty_points_ledger(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.loyalty_redemption_allocations
    ADD CONSTRAINT loyalty_redemption_allocations_redeem_id_fkey FOREIGN KEY (redeem_id) REFERENCES public.loyalty_points_ledger(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.loyalty_settings
    ADD CONSTRAINT loyalty_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.marketing_coupons
    ADD CONSTRAINT marketing_coupons_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.marketing_promotion_categories
    ADD CONSTRAINT marketing_promotion_categories_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.marketing_promotions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.marketing_promotion_products
    ADD CONSTRAINT marketing_promotion_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.marketing_promotion_products
    ADD CONSTRAINT marketing_promotion_products_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.marketing_promotions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.marketing_promotions
    ADD CONSTRAINT marketing_promotions_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.payment_events
    ADD CONSTRAINT payment_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.platform_company_profile
    ADD CONSTRAINT platform_company_profile_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_prices
    ADD CONSTRAINT product_prices_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_specs
    ADD CONSTRAINT product_specs_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.storefront_notification_events
    ADD CONSTRAINT storefront_notification_events_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.storefront_notifications(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.storefront_notification_settings
    ADD CONSTRAINT storefront_notification_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.storefront_notifications
    ADD CONSTRAINT storefront_notifications_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.storefront_notifications
    ADD CONSTRAINT storefront_notifications_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.storefront_webchat
    ADD CONSTRAINT storefront_webchat_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.user_favorites
    ADD CONSTRAINT user_favorites_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_favorites
    ADD CONSTRAINT user_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE POLICY "Admins manage homepage hero slides" ON public.homepage_hero_slides TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Admins manage marketing coupons" ON public.marketing_coupons TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Admins manage marketing promotions" ON public.marketing_promotions TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Admins manage promotion category targets" ON public.marketing_promotion_categories TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Admins manage promotion product targets" ON public.marketing_promotion_products TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Public can read active homepage hero slides" ON public.homepage_hero_slides FOR SELECT TO anon, authenticated USING (((is_active = true) AND ((starts_at IS NULL) OR (starts_at <= now())) AND ((ends_at IS NULL) OR (ends_at > now()))));

CREATE POLICY "Super admins read company profile" ON public.platform_company_profile FOR SELECT TO authenticated USING (public.has_role('admin'::public.app_role));

CREATE POLICY "Super admins update company profile" ON public.platform_company_profile FOR UPDATE TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "Users can add their own favorites" ON public.user_favorites FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can read their own favorites" ON public.user_favorites FOR SELECT TO authenticated USING ((auth.uid() = user_id));

CREATE POLICY "Users can remove their own favorites" ON public.user_favorites FOR DELETE TO authenticated USING ((auth.uid() = user_id));

CREATE POLICY "admin user permissions deny client access" ON public.admin_user_permissions TO anon, authenticated USING (false) WITH CHECK (false);

ALTER TABLE public.admin_user_access_audit ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.admin_user_permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins manage platform settings" ON public.platform_settings TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

ALTER TABLE public.homepage_hero_slides ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.loyalty_points_ledger ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.loyalty_redemption_allocations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.loyalty_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.marketing_coupons ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.marketing_promotion_categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.marketing_promotion_products ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.marketing_promotions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "mci admin manages images" ON public.product_images TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "mci admin manages prices" ON public.product_prices TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "mci admin manages products" ON public.products TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "mci admin manages specs" ON public.product_specs TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "mci public reads published images" ON public.product_images FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_images.product_id) AND (p.status = 'published'::text)))));

CREATE POLICY "mci public reads published prices" ON public.product_prices FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_prices.product_id) AND (p.status = 'published'::text)))));

CREATE POLICY "mci public reads published products" ON public.products FOR SELECT TO anon, authenticated USING ((status = 'published'::text));

CREATE POLICY "mci public reads published specs" ON public.product_specs FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.id = product_specs.product_id) AND (p.status = 'published'::text)))));

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own roles readable" ON public.user_roles FOR SELECT TO authenticated USING ((user_id = auth.uid()));

CREATE POLICY "owner reads order items" ON public.order_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_items.order_id) AND ((o.user_id = auth.uid()) OR public.has_role('admin'::public.app_role))))));

CREATE POLICY "owner reads orders" ON public.orders FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role('admin'::public.app_role)));

ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.platform_company_profile ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.product_prices ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.product_specs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public reads stock confirmation setting" ON public.platform_settings FOR SELECT TO anon, authenticated USING ((setting_key = 'manual_stock_confirmation'::text));

ALTER TABLE public.shipping_provider_credentials ENABLE ROW LEVEL SECURITY;

CREATE POLICY "storefront notification events admin read" ON public.storefront_notification_events FOR SELECT TO authenticated USING (public.has_role('admin'::public.app_role));

CREATE POLICY "storefront notification settings admin manage" ON public.storefront_notification_settings TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "storefront notification settings public read" ON public.storefront_notification_settings FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "storefront notifications admin manage" ON public.storefront_notifications TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK (public.has_role('admin'::public.app_role));

CREATE POLICY "storefront notifications public active read" ON public.storefront_notifications FOR SELECT TO anon, authenticated USING (((is_active = true) AND ((starts_at IS NULL) OR (starts_at <= now())) AND ((ends_at IS NULL) OR (ends_at >= now()))));

CREATE POLICY "storefront webchat admin read" ON public.storefront_webchat FOR SELECT TO authenticated USING (public.has_role('admin'::public.app_role));

CREATE POLICY "storefront webchat admin update" ON public.storefront_webchat FOR UPDATE TO authenticated USING (public.has_role('admin'::public.app_role)) WITH CHECK ((public.has_role('admin'::public.app_role) AND (id = 1)));

CREATE POLICY "storefront webchat public active read" ON public.storefront_webchat FOR SELECT TO anon, authenticated USING (((is_active = true) AND (length(btrim(embed_code)) > 0)));

ALTER TABLE public.storefront_notification_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.storefront_notification_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.storefront_notifications ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.storefront_webchat ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_favorites ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.loyalty_points_ledger TO service_role;

REVOKE ALL ON FUNCTION public.admin_adjust_loyalty_points(p_user_id uuid, p_points integer, p_reason text, p_admin_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_adjust_loyalty_points(p_user_id uuid, p_points integer, p_reason text, p_admin_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.admin_save_product(p_id uuid, p_name text, p_brand text, p_sku text, p_category text, p_description text, p_status text, p_customer_price numeric, p_image_url text, p_weight_kg numeric, p_height_cm numeric, p_width_cm numeric, p_length_cm numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_save_product(p_id uuid, p_name text, p_brand text, p_sku text, p_category text, p_description text, p_status text, p_customer_price numeric, p_image_url text, p_weight_kg numeric, p_height_cm numeric, p_width_cm numeric, p_length_cm numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.apply_loyalty_redemption(p_order_id uuid, p_user_id uuid, p_points integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.apply_loyalty_redemption(p_order_id uuid, p_user_id uuid, p_points integer) TO service_role;

REVOKE ALL ON FUNCTION public.apply_payment_status(p_order_id uuid, p_provider text, p_charge_id text, p_status text, p_event_id text, p_amount numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.apply_payment_status(p_order_id uuid, p_provider text, p_charge_id text, p_status text, p_event_id text, p_amount numeric) TO service_role;

REVOKE ALL ON FUNCTION public.claim_refund(p_lease_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_refund(p_lease_seconds integer) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_sale_stock(p_items jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.get_storefront_recent_sales() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_storefront_recent_sales() TO anon;
GRANT ALL ON FUNCTION public.get_storefront_recent_sales() TO authenticated;

REVOKE ALL ON FUNCTION public.has_role(_role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.has_role(_role public.app_role) TO authenticated;
GRANT ALL ON FUNCTION public.has_role(_role public.app_role) TO service_role;

REVOKE ALL ON FUNCTION public.loyalty_balance(p_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.loyalty_balance(p_user_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.loyalty_customers_summary() FROM PUBLIC;
GRANT ALL ON FUNCTION public.loyalty_customers_summary() TO service_role;

REVOKE ALL ON FUNCTION public.loyalty_expire_points(p_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.loyalty_expire_points(p_user_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.loyalty_max_redeem(p_user_id uuid, p_products_total numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.loyalty_max_redeem(p_user_id uuid, p_products_total numeric) TO service_role;

REVOKE ALL ON FUNCTION public.loyalty_on_order_status() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.loyalty_program_stats() FROM PUBLIC;
GRANT ALL ON FUNCTION public.loyalty_program_stats() TO service_role;

REVOKE ALL ON FUNCTION public.record_refund_failure(p_order_id uuid, p_error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_refund_failure(p_order_id uuid, p_error text) TO service_role;

REVOKE ALL ON FUNCTION public.set_product_stock(p_id uuid, p_stock integer, p_confirmed boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_product_stock(p_id uuid, p_stock integer, p_confirmed boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.set_stock_confirmation_mode(p_enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_stock_confirmation_mode(p_enabled boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.track_storefront_notification_event(p_notification_id uuid, p_event_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.track_storefront_notification_event(p_notification_id uuid, p_event_type text) TO anon;
GRANT ALL ON FUNCTION public.track_storefront_notification_event(p_notification_id uuid, p_event_type text) TO authenticated;

GRANT ALL ON TABLE public.admin_user_access_audit TO service_role;

GRANT ALL ON TABLE public.loyalty_redemption_allocations TO service_role;

GRANT ALL ON TABLE public.loyalty_settings TO service_role;

GRANT SELECT ON TABLE public.order_items TO authenticated;
GRANT ALL ON TABLE public.order_items TO service_role;

GRANT SELECT ON TABLE public.orders TO authenticated;
GRANT ALL ON TABLE public.orders TO service_role;

GRANT ALL ON TABLE public.payment_events TO service_role;

GRANT SELECT,USAGE ON SEQUENCE public.payment_events_id_seq TO service_role;

GRANT SELECT,UPDATE ON TABLE public.platform_company_profile TO authenticated;
GRANT ALL ON TABLE public.platform_company_profile TO service_role;

GRANT SELECT ON TABLE public.product_images TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_images TO authenticated;
GRANT ALL ON TABLE public.product_images TO service_role;

GRANT SELECT ON TABLE public.product_prices TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_prices TO authenticated;
GRANT ALL ON TABLE public.product_prices TO service_role;

GRANT SELECT ON TABLE public.product_specs TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_specs TO authenticated;
GRANT ALL ON TABLE public.product_specs TO service_role;

GRANT SELECT ON TABLE public.products TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.products TO authenticated;
GRANT ALL ON TABLE public.products TO service_role;

GRANT SELECT ON TABLE public.storefront_notification_events TO authenticated;

GRANT INSERT,UPDATE ON TABLE public.storefront_notification_settings TO authenticated;

GRANT SELECT(id) ON TABLE public.storefront_notification_settings TO anon;
GRANT SELECT(id) ON TABLE public.storefront_notification_settings TO authenticated;

GRANT SELECT(real_sales_enabled) ON TABLE public.storefront_notification_settings TO anon;
GRANT SELECT(real_sales_enabled) ON TABLE public.storefront_notification_settings TO authenticated;

GRANT INSERT,DELETE,UPDATE ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(id) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(id) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(kind) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(kind) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(title) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(title) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(message) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(message) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(product_id) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(product_id) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(product_name) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(product_name) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(image_url) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(image_url) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(cta_label) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(cta_label) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(cta_url) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(cta_url) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(audience) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(audience) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(interval_seconds) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(interval_seconds) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(starts_at) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(starts_at) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(ends_at) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(ends_at) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(is_active) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(is_active) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(sort_order) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(sort_order) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(impressions) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(impressions) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(clicks) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(clicks) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(created_at) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(created_at) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT(updated_at) ON TABLE public.storefront_notifications TO anon;
GRANT SELECT(updated_at) ON TABLE public.storefront_notifications TO authenticated;

GRANT SELECT ON TABLE public.storefront_webchat TO anon;
GRANT SELECT ON TABLE public.storefront_webchat TO authenticated;

GRANT UPDATE(provider) ON TABLE public.storefront_webchat TO authenticated;

GRANT UPDATE(embed_code) ON TABLE public.storefront_webchat TO authenticated;

GRANT UPDATE(is_active) ON TABLE public.storefront_webchat TO authenticated;

GRANT UPDATE(updated_at) ON TABLE public.storefront_webchat TO authenticated;

GRANT UPDATE(updated_by) ON TABLE public.storefront_webchat TO authenticated;

GRANT SELECT,INSERT,DELETE ON TABLE public.user_favorites TO authenticated;

GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;

-- Storage: imagens de produto e banners da home (leitura pública, escrita só de admin).
CREATE POLICY "Admins delete homepage banner images" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'homepage-banners'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Admins delete product images" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'product-images'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Admins update homepage banner images" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'homepage-banners'::text) AND public.has_role('admin'::public.app_role))) WITH CHECK (((bucket_id = 'homepage-banners'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Admins update product images" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'product-images'::text) AND public.has_role('admin'::public.app_role))) WITH CHECK (((bucket_id = 'product-images'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Admins upload homepage banner images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'homepage-banners'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Admins upload product images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'product-images'::text) AND public.has_role('admin'::public.app_role)));
CREATE POLICY "Public can view homepage banner images" ON storage.objects FOR SELECT TO anon, authenticated USING ((bucket_id = 'homepage-banners'::text));
CREATE POLICY "Public can view product images" ON storage.objects FOR SELECT TO anon, authenticated USING ((bucket_id = 'product-images'::text));

-- Configurações iniciais (linhas únicas que as telas de admin editam).
INSERT INTO public.loyalty_settings (id, enabled, points_per_real, real_per_100_points, max_redeem_pct, min_redeem_points, grace_days, expiry_months, updated_at, updated_by) VALUES (true, true, 1.00, 1.00, 20.00, 100, 7, 12, now(), NULL) ON CONFLICT DO NOTHING;
INSERT INTO public.platform_company_profile (id, legal_name, trade_name, cnpj, state_registration, municipal_registration, tax_regime, address_postal_code, address_street, address_number, address_complement, address_district, address_city, address_state, address_country, phone, institutional_email, website, store_name, store_support_email, store_support_phone, store_footer_text, updated_at, updated_by) VALUES (1, '', 'Bewe Acessórios', '', '', '', '', '', '', '', '', '', '', '  ', 'Brasil', '', '', '', 'Bewe Acessórios', '', '', '', now(), NULL) ON CONFLICT DO NOTHING;
INSERT INTO public.platform_settings (setting_key, setting_value, updated_at, updated_by) VALUES ('manual_stock_confirmation', '{"enabled": true}', now(), NULL) ON CONFLICT DO NOTHING;
INSERT INTO public.storefront_notification_settings (id, real_sales_enabled, updated_by, updated_at) VALUES (true, false, NULL, now()) ON CONFLICT DO NOTHING;
INSERT INTO public.storefront_webchat (id, provider, embed_code, is_active, updated_at, updated_by) VALUES (1, 'tendidesk', '', false, now(), NULL) ON CONFLICT DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types, owner, created_at, updated_at) VALUES ('product-images', 'product-images', true, 8388608, '{image/jpeg,image/png,image/webp,image/avif}', NULL, now(), now()) ON CONFLICT DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types, owner, created_at, updated_at) VALUES ('homepage-banners', 'homepage-banners', true, 8388608, '{image/jpeg,image/png,image/webp,image/avif}', NULL, now(), now()) ON CONFLICT DO NOTHING;

commit;
