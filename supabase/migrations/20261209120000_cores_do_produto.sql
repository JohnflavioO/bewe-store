-- Cores do produto (opcional por produto), como em lojas de óculos.
-- - products.colors_enabled liga a escolha de cor; products.color_options guarda a lista:
--   [{ "name": "Preto", "hex": "#111111", "available": true, "image": "https://..." }]
-- - order_items.color guarda a cor escolhida. O mesmo produto pode entrar no pedido
--   em cores diferentes (uma linha por cor).
-- - O estoque continua por produto; a baixa e a devolução somam as linhas do mesmo produto.
begin;

create function public.valid_color_options(p jsonb) returns boolean
    language sql immutable
    set search_path to 'pg_catalog', 'public'
    as $$
  select case when jsonb_typeof(p) is distinct from 'array' then false else
    jsonb_array_length(p) <= 20
    and not exists (
      select 1 from jsonb_array_elements(p) e
      where jsonb_typeof(e) <> 'object'
         or jsonb_typeof(e->'name') is distinct from 'string'
         or length(btrim(e->>'name')) not between 1 and 40
         or (e->>'name') <> btrim(e->>'name')
         or coalesce(e->>'hex', '') !~ '^#[0-9a-fA-F]{6}$'
         or (e ? 'available' and jsonb_typeof(e->'available') <> 'boolean')
         or (e ? 'image' and jsonb_typeof(e->'image') <> 'null'
             and (jsonb_typeof(e->'image') <> 'string' or (e->>'image') !~ '^https://'
                  or length(e->>'image') > 2048))
    )
    and (select count(*) from jsonb_array_elements(p))
        = (select count(distinct lower(e->>'name')) from jsonb_array_elements(p) e)
  end
$$;

alter table public.products
  add column colors_enabled boolean not null default false,
  add column color_options jsonb not null default '[]'::jsonb,
  add constraint products_color_options_valid check (public.valid_color_options(color_options)),
  add constraint products_colors_enabled_needs_options
    check (not colors_enabled or jsonb_array_length(color_options) > 0);

alter table public.order_items
  add column color text,
  add constraint order_items_color_check check (color is null or length(btrim(color)) between 1 and 40);
alter table public.order_items drop constraint order_items_order_id_product_id_key;
create unique index order_items_order_product_color_uq
  on public.order_items (order_id, product_id, coalesce(color, ''));

-- Pedido: valida a cor de cada item e confere o estoque somando as cores do mesmo produto.
create or replace function public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) returns uuid
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_id uuid;
  v_total numeric(12,2) := 0;
  v_base_price numeric(12,2);
  v_line_total numeric(12,2);
  v_color text;
  v_product_qty integer;
  r record;
begin
  select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'itens inválidos' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    group by e->>'product_id', nullif(btrim(e->>'color'), '') having count(*) > 1
  ) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  insert into public.orders (user_id, idempotency_key, total) values (p_user_id, p_idempotency_key, 0.01)
    on conflict (user_id, idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
    return v_id;
  end if;

  for r in
    select p.id, p.name, pr.customer_price, p.stock_quantity, p.colors_enabled, p.color_options,
      (e->>'qty')::integer as qty, nullif(btrim(e->>'color'), '') as color
    from jsonb_array_elements(p_items) e
    join public.products p on p.id = (e->>'product_id')::uuid and p.status = 'published'
    join public.product_prices pr on pr.product_id = p.id
    order by p.id, 8
  loop
    if r.qty is null or r.qty < 1 then raise exception 'quantidade inválida' using errcode = '22023'; end if;
    if r.colors_enabled then
      if r.color is null then
        raise exception 'escolha a cor de %', r.name using errcode = '22023';
      end if;
      select c->>'name' into v_color from jsonb_array_elements(r.color_options) c
       where c->>'name' = r.color and coalesce((c->>'available')::boolean, true);
      if v_color is null then
        raise exception 'cor indisponível para %', r.name using errcode = '23514';
      end if;
    else
      v_color := null;  -- produto sem escolha de cor: ignora o que vier
    end if;
    select sum((x->>'qty')::integer) into v_product_qty
      from jsonb_array_elements(p_items) x where (x->>'product_id')::uuid = r.id;
    if r.stock_quantity is null or r.stock_quantity < v_product_qty then
      raise exception 'estoque insuficiente para %', r.id using errcode = '23514';
    end if;
    v_base_price := r.customer_price;
    if v_base_price is null or v_base_price <= 0 then raise exception 'produto sem preço válido' using errcode = '23514'; end if;
    v_line_total := round(v_base_price * r.qty, 2);

    if v_line_total <= 0 then raise exception 'O desconto aplicado deixou o produto sem valor de cobrança.' using errcode = '23514'; end if;
    insert into public.order_items (order_id, product_id, name_snapshot, unit_price, qty, line_total, color)
      values (v_id, r.id, r.name, round(v_line_total / r.qty, 2), r.qty, v_line_total, v_color);
    v_total := v_total + v_line_total;
    v_color := null;
  end loop;

  if (select count(*) from public.order_items where order_id = v_id) <> jsonb_array_length(p_items) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  update public.orders set total = v_total + coalesce(shipping_amount, 0), updated_at = now() where id = v_id;
  return v_id;
end $$;

-- Pagamento: estoque conferido, baixado e devolvido pela soma das linhas de cada produto.
create or replace function public.apply_payment_status(p_order_id uuid, p_provider text, p_charge_id text, p_status text, p_event_id text, p_amount numeric) returns public.order_status
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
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
      select i.qty, p.stock_quantity
      from (select product_id, sum(qty) as qty from public.order_items
             where order_id = o.id group by product_id) i
      join public.products p on p.id = i.product_id
      order by p.id for update of p
    loop
      if r.stock_quantity is null or r.stock_quantity < r.qty then v_short := true; end if;
    end loop;
    if v_short then
      update public.orders set status = 'refund_required', refund_reason = 'estoque insuficiente',
        refund_idempotency_key = gen_random_uuid(), provider = p_provider, provider_charge_id = p_charge_id,
        updated_at = now() where id = o.id;
    else
      update public.products p set stock_quantity = p.stock_quantity - i.qty
        from (select product_id, sum(qty) as qty from public.order_items
               where order_id = o.id group by product_id) i
       where p.id = i.product_id;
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
        from (select product_id, sum(qty) as qty from public.order_items
               where order_id = o.id group by product_id) i
       where p.id = i.product_id and p.stock_quantity is not null;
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

commit;
