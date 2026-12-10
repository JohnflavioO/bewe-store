-- Fase 1.2 da plataforma de lojas: as regras do banco separam as lojas.
-- Antes: "admin" mandava em tudo. Agora: cada lojista só lê e altera os dados da própria loja
-- (o super admin, em todas). A vitrine só mostra lojas ativas.
-- Ainda nesta etapa: quem já é admin da Bewê continua admin da Bewê (sincronizado com user_roles),
-- e o que o lojista grava vai para a loja dele (acting_store_id). O site escolher a loja pelo
-- endereço e as rotas do servidor (pedidos, pontos, frete) por loja ficam para a etapa 1.3.
begin;

-- Funções de apoio ------------------------------------------------------------------------
/* Loja em que o usuário está trabalhando: a única loja dele; senão, a Bewê. */
create function public.acting_store_id() returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(
    (select (array_agg(m.store_id))[1] from public.store_members m
      where m.user_id = auth.uid() having count(*) = 1),
    public.default_store_id())
$$;

create function public.store_is_active(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select exists (select 1 from public.stores where id = p_store and status = 'active') $$;

/* Administra alguma loja (usado só onde o arquivo ainda não diz de que loja é). */
create function public.is_any_store_admin() returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select auth.uid() is not null and (public.is_platform_admin() or exists (
    select 1 from public.store_members m join public.stores s on s.id = m.store_id
    where m.user_id = auth.uid() and s.status <> 'canceled'))
$$;

create function public.product_store_id(p_product uuid) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select store_id from public.products where id = p_product $$;

create function public.promotion_store_id(p_promotion uuid) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select store_id from public.marketing_promotions where id = p_promotion $$;

create function public.notification_store_id(p_notification uuid) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select store_id from public.storefront_notifications where id = p_notification $$;

/* Foto de produto: a pasta é o id do produto (produto/arquivo.jpg). */
create function public.storage_product_store(p_name text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select p.store_id from public.products p
  where split_part(coalesce(p_name, ''), '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p.id = split_part(p_name, '/', 1)::uuid
$$;

do $$
declare f text;
begin
  foreach f in array array['acting_store_id()', 'store_is_active(uuid)', 'is_any_store_admin()',
    'product_store_id(uuid)', 'promotion_store_id(uuid)', 'notification_store_id(uuid)',
    'storage_product_store(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- O que o lojista grava vai para a loja dele ------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'products', 'product_categories', 'orders', 'homepage_hero_slides',
    'marketing_coupons', 'marketing_promotions', 'loyalty_points_ledger', 'loyalty_settings',
    'platform_company_profile', 'platform_settings', 'shipping_provider_credentials',
    'storefront_notifications', 'storefront_notification_settings', 'storefront_webchat',
    'storefront_theme', 'storefront_contact', 'admin_user_permissions', 'admin_user_access_audit'
  ] loop
    execute format('alter table public.%I alter column store_id set default public.acting_store_id()', t);
  end loop;
end $$;

-- Pontos de um pedido são da loja do pedido.
create function public.loyalty_ledger_store_from_order() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if new.order_id is not null then
    select store_id into new.store_id from public.orders where id = new.order_id;
  end if;
  return new;
end $$;
create trigger loyalty_ledger_store_from_order before insert on public.loyalty_points_ledger
  for each row execute function public.loyalty_ledger_store_from_order();

-- Admin da Bewê (user_roles, usado pelo painel atual) = membro da loja nº 1.
create function public.sync_bewe_admin_membership() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if tg_op = 'INSERT' and new.role = 'admin' then
    insert into public.store_members (store_id, user_id, role)
    values (public.default_store_id(), new.user_id, 'admin') on conflict do nothing;
  elsif tg_op = 'DELETE' and old.role = 'admin' then
    delete from public.store_members where store_id = public.default_store_id() and user_id = old.user_id;
  end if;
  return null;
end $$;
create trigger sync_bewe_admin_membership after insert or delete on public.user_roles
  for each row execute function public.sync_bewe_admin_membership();
insert into public.store_members (store_id, user_id, role)
select public.default_store_id(), user_id, 'admin' from public.user_roles where role = 'admin'
on conflict do nothing;

-- Únicos dentro de cada loja (duas lojas podem ter o mesmo SKU, cupom ou categoria) ----------
drop index public.products_sku_ci_uq;
create unique index products_sku_ci_uq on public.products (store_id, upper(btrim(sku)))
  where sku is not null and btrim(sku) <> '';
drop index public.product_categories_name_uq;
create unique index product_categories_name_uq on public.product_categories (store_id, lower(btrim(name)));
alter table public.marketing_coupons drop constraint marketing_coupons_code_key;
drop index public.marketing_coupons_code_upper_idx;
create unique index marketing_coupons_code_upper_idx on public.marketing_coupons (store_id, upper(code));
alter table public.platform_settings drop constraint platform_settings_pkey;
alter table public.platform_settings add primary key (store_id, setting_key);

-- Regras de acesso por loja --------------------------------------------------------------
-- Produtos e filhos
drop policy "mci admin manages products" on public.products;
drop policy "mci public reads published products" on public.products;
create policy "store admins manage products" on public.products to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads published products" on public.products for select to anon, authenticated
  using (status = 'published' and public.store_is_active(store_id));

drop policy "mci admin manages images" on public.product_images;
drop policy "mci admin manages prices" on public.product_prices;
drop policy "mci admin manages specs" on public.product_specs;
drop policy "mci public reads published images" on public.product_images;
drop policy "mci public reads published prices" on public.product_prices;
drop policy "mci public reads published specs" on public.product_specs;
do $$
declare t text;
begin
  foreach t in array array['product_images', 'product_prices', 'product_specs'] loop
    execute format(
      'create policy "store admins manage %1$s" on public.%1$I to authenticated
         using (public.is_store_admin(public.product_store_id(product_id)))
         with check (public.is_store_admin(public.product_store_id(product_id)))', t);
    execute format(
      'create policy "public reads published %1$s" on public.%1$I for select to anon, authenticated
         using (exists (select 1 from public.products p where p.id = %1$I.product_id
                        and p.status = ''published'' and public.store_is_active(p.store_id)))', t);
  end loop;
end $$;

-- Categorias, tema, contato
drop policy "admins manage product categories" on public.product_categories;
drop policy "public reads product categories" on public.product_categories;
create policy "store admins manage product categories" on public.product_categories to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads product categories" on public.product_categories for select to anon, authenticated
  using (public.store_is_active(store_id));

drop policy "admins manage storefront theme" on public.storefront_theme;
drop policy "public reads storefront theme" on public.storefront_theme;
create policy "store admins manage storefront theme" on public.storefront_theme to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads storefront theme" on public.storefront_theme for select to anon, authenticated
  using (public.store_is_active(store_id));

drop policy "admins manage storefront contact" on public.storefront_contact;
drop policy "public reads storefront contact" on public.storefront_contact;
create policy "store admins manage storefront contact" on public.storefront_contact to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads storefront contact" on public.storefront_contact for select to anon, authenticated
  using (public.store_is_active(store_id));

-- Banners
drop policy "Admins manage homepage hero slides" on public.homepage_hero_slides;
drop policy "Public can read active homepage hero slides" on public.homepage_hero_slides;
create policy "store admins manage homepage hero slides" on public.homepage_hero_slides to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads active homepage hero slides" on public.homepage_hero_slides for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
         and public.store_is_active(store_id));

-- Marketing
drop policy "Admins manage marketing coupons" on public.marketing_coupons;
drop policy "Admins manage marketing promotions" on public.marketing_promotions;
drop policy "Admins manage promotion category targets" on public.marketing_promotion_categories;
drop policy "Admins manage promotion product targets" on public.marketing_promotion_products;
create policy "store admins manage marketing coupons" on public.marketing_coupons to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "store admins manage marketing promotions" on public.marketing_promotions to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "store admins manage promotion category targets" on public.marketing_promotion_categories
  to authenticated
  using (public.is_store_admin(public.promotion_store_id(promotion_id)))
  with check (public.is_store_admin(public.promotion_store_id(promotion_id)));
create policy "store admins manage promotion product targets" on public.marketing_promotion_products
  to authenticated
  using (public.is_store_admin(public.promotion_store_id(promotion_id)))
  with check (public.is_store_admin(public.promotion_store_id(promotion_id))
              and public.product_store_id(product_id) = public.promotion_store_id(promotion_id));

-- Dados da empresa e configurações
drop policy "Super admins read company profile" on public.platform_company_profile;
drop policy "Super admins update company profile" on public.platform_company_profile;
create policy "store admins read company profile" on public.platform_company_profile for select to authenticated
  using (public.is_store_admin(store_id));
create policy "store admins update company profile" on public.platform_company_profile for update to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));

drop policy "admins manage platform settings" on public.platform_settings;
drop policy "public reads stock confirmation setting" on public.platform_settings;
create policy "store admins manage settings" on public.platform_settings to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads stock confirmation setting" on public.platform_settings for select to anon, authenticated
  using (setting_key = 'manual_stock_confirmation' and public.store_is_active(store_id));

-- Pedidos: o cliente vê os dele; o lojista, os da loja dele.
drop policy "owner reads orders" on public.orders;
drop policy "owner reads order items" on public.order_items;
create policy "owner or store admin reads orders" on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_store_admin(store_id));
create policy "owner or store admin reads order items" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id
                 and (o.user_id = auth.uid() or public.is_store_admin(o.store_id))));

-- Notificações e chat da vitrine
drop policy "storefront notification events admin read" on public.storefront_notification_events;
drop policy "storefront notification settings admin manage" on public.storefront_notification_settings;
drop policy "storefront notification settings public read" on public.storefront_notification_settings;
drop policy "storefront notifications admin manage" on public.storefront_notifications;
drop policy "storefront notifications public active read" on public.storefront_notifications;
drop policy "storefront webchat admin read" on public.storefront_webchat;
drop policy "storefront webchat admin update" on public.storefront_webchat;
drop policy "storefront webchat public active read" on public.storefront_webchat;
create policy "store admins read notification events" on public.storefront_notification_events
  for select to authenticated
  using (public.is_store_admin(public.notification_store_id(notification_id)));
create policy "store admins manage notification settings" on public.storefront_notification_settings
  to authenticated using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads notification settings" on public.storefront_notification_settings
  for select to anon, authenticated using (public.store_is_active(store_id));
create policy "store admins manage notifications" on public.storefront_notifications to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads active notifications" on public.storefront_notifications
  for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now())
         and public.store_is_active(store_id));
create policy "store admins read webchat" on public.storefront_webchat for select to authenticated
  using (public.is_store_admin(store_id));
create policy "store admins update webchat" on public.storefront_webchat for update to authenticated
  using (public.is_store_admin(store_id)) with check (public.is_store_admin(store_id));
create policy "public reads active webchat" on public.storefront_webchat for select to anon, authenticated
  using (is_active and length(btrim(embed_code)) > 0 and public.store_is_active(store_id));

-- Arquivos: foto de produto só pelo lojista do produto; banners por quem administra uma loja
-- (a pasta por loja dos banners entra na etapa 1.3).
drop policy "Admins upload product images" on storage.objects;
drop policy "Admins update product images" on storage.objects;
drop policy "Admins delete product images" on storage.objects;
drop policy "Admins upload homepage banner images" on storage.objects;
drop policy "Admins update homepage banner images" on storage.objects;
drop policy "Admins delete homepage banner images" on storage.objects;
create policy "Store admins upload product images" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_store_admin(public.storage_product_store(name)));
create policy "Store admins update product images" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin(public.storage_product_store(name)))
  with check (bucket_id = 'product-images' and public.is_store_admin(public.storage_product_store(name)));
create policy "Store admins delete product images" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin(public.storage_product_store(name)));
create policy "Store admins upload homepage banner images" on storage.objects for insert to authenticated
  with check (bucket_id = 'homepage-banners' and public.is_any_store_admin());
create policy "Store admins update homepage banner images" on storage.objects for update to authenticated
  using (bucket_id = 'homepage-banners' and public.is_any_store_admin())
  with check (bucket_id = 'homepage-banners' and public.is_any_store_admin());
create policy "Store admins delete homepage banner images" on storage.objects for delete to authenticated
  using (bucket_id = 'homepage-banners' and public.is_any_store_admin());

-- Funções do painel conferem a loja -------------------------------------------------------
drop function public.generate_product_sku(text);
/* SKU automático: 3 letras da categoria + número (ex.: OCU-00001), único dentro da loja. */
create function public.generate_product_sku(p_category text, p_store uuid) returns text
    language plpgsql
    set search_path to 'public'
    as $$
declare v_prefix text; v_sku text;
begin
  v_prefix := upper(left(regexp_replace(
    translate(lower(coalesce(p_category, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
    '[^a-z]', '', 'g'), 3));
  if length(v_prefix) < 3 then v_prefix := 'PRD'; end if;
  loop
    v_sku := v_prefix || '-' || lpad(nextval('public.product_sku_seq')::text, 5, '0');
    exit when not exists (select 1 from public.products where store_id = p_store and upper(btrim(sku)) = v_sku);
  end loop;
  return v_sku;
end $$;
revoke all on function public.generate_product_sku(text, uuid) from public;

create or replace function public.admin_save_product(p_id uuid, p_name text, p_brand text, p_sku text, p_category text, p_description text, p_status text, p_customer_price numeric, p_image_url text, p_weight_kg numeric, p_height_cm numeric, p_width_cm numeric, p_length_cm numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid; v_store uuid;
  v_sku text := nullif(btrim(p_sku), ''); v_category text := nullif(btrim(p_category), '');
begin
  -- Produto novo vai para a loja de quem cadastra; edição fica na loja do produto.
  if p_id is null then v_store := public.acting_store_id();
  else select store_id into v_store from public.products where id = p_id;
  end if;
  if auth.uid() is null or not public.is_store_admin(coalesce(v_store, public.acting_store_id())) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if v_store is null then raise exception 'Produto não encontrado' using errcode = 'P0002'; end if;
  if p_name is null or length(btrim(p_name)) = 0 then raise exception 'Informe o nome do produto' using errcode = '22023'; end if;
  if p_status not in ('draft', 'published') then raise exception 'Status inválido' using errcode = '22023'; end if;
  if p_customer_price is not null and p_customer_price < 0 then raise exception 'Preço ao cliente inválido' using errcode = '22023'; end if;
  if p_image_url is not null and p_image_url !~ '^https://' then raise exception 'A imagem precisa usar HTTPS' using errcode = '22023'; end if;
  if p_weight_kg is not null and p_weight_kg <= 0 then raise exception 'Peso deve ser maior que zero' using errcode = '22023'; end if;
  if p_height_cm is not null and p_height_cm <= 0 then raise exception 'Altura deve ser maior que zero' using errcode = '22023'; end if;
  if p_width_cm is not null and p_width_cm <= 0 then raise exception 'Largura deve ser maior que zero' using errcode = '22023'; end if;
  if p_length_cm is not null and p_length_cm <= 0 then raise exception 'Comprimento deve ser maior que zero' using errcode = '22023'; end if;

  -- Categoria digitada que ainda não existe entra no cadastro de categorias da loja.
  if v_category is not null then
    insert into public.product_categories(store_id, name) values (v_store, v_category)
    on conflict (store_id, (lower(btrim(name)))) do nothing;
  end if;
  -- SKU em branco: mantém o atual (edição) ou gera um novo.
  if v_sku is null and p_id is not null then
    select sku into v_sku from public.products where id = p_id;
  end if;
  if v_sku is null then v_sku := public.generate_product_sku(v_category, v_store); end if;

  if p_id is null then
    insert into public.products(store_id, name, brand, sku, category, description, status, weight_kg, height_cm, width_cm, length_cm)
    values (v_store, btrim(p_name), coalesce(btrim(p_brand), ''), v_sku, v_category, nullif(btrim(p_description), ''), p_status, p_weight_kg, p_height_cm, p_width_cm, p_length_cm)
    returning id into v_id;
  else
    update public.products set name = btrim(p_name), brand = coalesce(btrim(p_brand), ''), sku = v_sku,
      category = v_category, description = nullif(btrim(p_description), ''), status = p_status,
      weight_kg = p_weight_kg, height_cm = p_height_cm, width_cm = p_width_cm, length_cm = p_length_cm,
      row_version = row_version + 1, updated_at = now()
    where id = p_id and store_id = v_store returning id into v_id;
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

create or replace function public.admin_rename_category(p_id uuid, p_name text) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_old text; v_store uuid; v_new text := btrim(coalesce(p_name, ''));
begin
  select name, store_id into v_old, v_store from public.product_categories where id = p_id for update;
  if auth.uid() is null or not public.is_store_admin(coalesce(v_store, public.acting_store_id())) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if length(v_new) not between 1 and 60 then
    raise exception 'O nome da categoria deve ter de 1 a 60 caracteres' using errcode = '22023';
  end if;
  if v_old is null then raise exception 'Categoria não encontrada' using errcode = 'P0002'; end if;
  if exists (select 1 from public.product_categories
             where store_id = v_store and id <> p_id and lower(btrim(name)) = lower(v_new)) then
    raise exception 'Já existe uma categoria com esse nome' using errcode = '23505';
  end if;
  update public.product_categories set name = v_new where id = p_id;
  update public.products set category = v_new, updated_at = now()
    where store_id = v_store and lower(btrim(category)) = lower(btrim(v_old));
  update public.marketing_promotion_categories c set category = v_new
    from public.marketing_promotions p
    where p.id = c.promotion_id and p.store_id = v_store
      and lower(btrim(c.category)) = lower(btrim(v_old));
end $$;

create or replace function public.admin_delete_category(p_id uuid) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_name text; v_store uuid; v_count integer;
begin
  select name, store_id into v_name, v_store from public.product_categories where id = p_id;
  if auth.uid() is null or not public.is_store_admin(coalesce(v_store, public.acting_store_id())) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Categoria não encontrada' using errcode = 'P0002'; end if;
  select count(*) into v_count from public.products
   where store_id = v_store and lower(btrim(category)) = lower(btrim(v_name));
  if v_count > 0 then
    raise exception 'A categoria tem % produto(s). Mude esses produtos de categoria antes de excluir.', v_count
      using errcode = '23503';
  end if;
  delete from public.product_categories where id = p_id;
end $$;

create or replace function public.set_product_stock(p_id uuid, p_stock integer, p_confirmed boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if auth.uid() is null
     or not public.is_store_admin(coalesce(public.product_store_id(p_id), public.acting_store_id())) then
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

create or replace function public.confirm_sale_stock(p_items jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare r record;
begin
  if auth.uid() is null or exists (
    select 1 from jsonb_array_elements(p_items) e
    join public.products p on p.id = (e->>'product_id')::uuid
    where not public.is_store_admin(p.store_id)
  ) or not public.is_any_store_admin() then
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

create or replace function public.set_stock_confirmation_mode(p_enabled boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or not public.is_store_admin(v_store) then
    raise exception 'Apenas administradores podem alterar esta configuração.' using errcode = '42501';
  end if;
  insert into public.platform_settings(store_id, setting_key, setting_value, updated_at, updated_by)
  values (v_store, 'manual_stock_confirmation', jsonb_build_object('enabled', p_enabled), now(), auth.uid())
  on conflict (store_id, setting_key) do update
    set setting_value = excluded.setting_value, updated_at = now(), updated_by = auth.uid();
end $$;

-- Pedido: todos os produtos da mesma loja (ativa); o pedido é dessa loja.
create or replace function public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) returns uuid
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_id uuid;
  v_store uuid;
  v_stores uuid[];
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
  select array_agg(distinct p.store_id) into v_stores
    from jsonb_array_elements(p_items) e join public.products p on p.id = (e->>'product_id')::uuid;
  if cardinality(v_stores) > 1 then
    raise exception 'Os produtos do carrinho são de lojas diferentes' using errcode = '23514';
  end if;
  v_store := v_stores[1];
  if v_store is null or not public.store_is_active(v_store) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  insert into public.orders (store_id, user_id, idempotency_key, total)
    values (v_store, p_user_id, p_idempotency_key, 0.01)
    on conflict (user_id, idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
    return v_id;
  end if;

  for r in
    select p.id, p.name, pr.customer_price, p.stock_quantity, p.colors_enabled, p.color_options,
      (e->>'qty')::integer as qty, nullif(btrim(e->>'color'), '') as color
    from jsonb_array_elements(p_items) e
    join public.products p on p.id = (e->>'product_id')::uuid and p.status = 'published' and p.store_id = v_store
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

commit;
