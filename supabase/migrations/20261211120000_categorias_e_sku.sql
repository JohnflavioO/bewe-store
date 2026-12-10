-- Categorias cadastradas antes dos produtos, e SKU automático quando o lojista não informa.
-- Os produtos continuam guardando o nome da categoria (products.category); esta tabela é o
-- cadastro (lista, ordem) usado pelo painel. Renomear aqui atualiza os produtos.
begin;

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint product_categories_name_check
    check (name = btrim(name) and length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index product_categories_name_uq on public.product_categories (lower(btrim(name)));

-- Categorias já usadas pelos produtos entram no cadastro.
insert into public.product_categories(name, position)
select name, (row_number() over (order by name))::int
from (select distinct on (lower(btrim(category))) btrim(category) as name
      from public.products where category is not null and btrim(category) <> '') c
on conflict do nothing;

alter table public.product_categories enable row level security;
create policy "public reads product categories" on public.product_categories
  for select to anon, authenticated using (true);
create policy "admins manage product categories" on public.product_categories
  to authenticated
  using (public.has_role('admin'::public.app_role))
  with check (public.has_role('admin'::public.app_role));
revoke all on table public.product_categories from anon, authenticated;
grant select on table public.product_categories to anon, authenticated;
grant insert, update, delete on table public.product_categories to authenticated;
grant all on table public.product_categories to service_role;

-- Renomeia a categoria e todos os produtos e promoções que usam o nome antigo.
create function public.admin_rename_category(p_id uuid, p_name text) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_old text; v_new text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.has_role('admin'::public.app_role) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if length(v_new) not between 1 and 60 then
    raise exception 'O nome da categoria deve ter de 1 a 60 caracteres' using errcode = '22023';
  end if;
  select name into v_old from public.product_categories where id = p_id for update;
  if v_old is null then raise exception 'Categoria não encontrada' using errcode = 'P0002'; end if;
  if exists (select 1 from public.product_categories
             where id <> p_id and lower(btrim(name)) = lower(v_new)) then
    raise exception 'Já existe uma categoria com esse nome' using errcode = '23505';
  end if;
  update public.product_categories set name = v_new where id = p_id;
  update public.products set category = v_new, updated_at = now()
    where lower(btrim(category)) = lower(btrim(v_old));
  update public.marketing_promotion_categories set category = v_new
    where lower(btrim(category)) = lower(btrim(v_old));
end $$;

-- Exclui a categoria só se nenhum produto a usa.
create function public.admin_delete_category(p_id uuid) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_name text; v_count integer;
begin
  if auth.uid() is null or not public.has_role('admin'::public.app_role) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  select name into v_name from public.product_categories where id = p_id;
  if v_name is null then raise exception 'Categoria não encontrada' using errcode = 'P0002'; end if;
  select count(*) into v_count from public.products where lower(btrim(category)) = lower(btrim(v_name));
  if v_count > 0 then
    raise exception 'A categoria tem % produto(s). Mude esses produtos de categoria antes de excluir.', v_count
      using errcode = '23503';
  end if;
  delete from public.product_categories where id = p_id;
end $$;

revoke all on function public.admin_rename_category(uuid, text) from public;
revoke all on function public.admin_delete_category(uuid) from public;
grant execute on function public.admin_rename_category(uuid, text) to authenticated;
grant execute on function public.admin_delete_category(uuid) to authenticated;

-- SKU automático: 3 letras da categoria + número sequencial (ex.: OCU-00001).
create sequence public.product_sku_seq;

create function public.generate_product_sku(p_category text) returns text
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
    exit when not exists (select 1 from public.products where upper(btrim(sku)) = v_sku);
  end loop;
  return v_sku;
end $$;
revoke all on function public.generate_product_sku(text) from public;

create or replace function public.admin_save_product(p_id uuid, p_name text, p_brand text, p_sku text, p_category text, p_description text, p_status text, p_customer_price numeric, p_image_url text, p_weight_kg numeric, p_height_cm numeric, p_width_cm numeric, p_length_cm numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid; v_sku text := nullif(btrim(p_sku), ''); v_category text := nullif(btrim(p_category), '');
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

  -- Categoria digitada que ainda não existe entra no cadastro de categorias.
  if v_category is not null then
    insert into public.product_categories(name) values (v_category)
    on conflict ((lower(btrim(name)))) do nothing;
  end if;
  -- SKU em branco: mantém o atual (edição) ou gera um novo.
  if v_sku is null and p_id is not null then
    select sku into v_sku from public.products where id = p_id;
  end if;
  if v_sku is null then v_sku := public.generate_product_sku(v_category); end if;

  if p_id is null then
    insert into public.products(name, brand, sku, category, description, status, weight_kg, height_cm, width_cm, length_cm)
    values (btrim(p_name), coalesce(btrim(p_brand), ''), v_sku, v_category, nullif(btrim(p_description), ''), p_status, p_weight_kg, p_height_cm, p_width_cm, p_length_cm)
    returning id into v_id;
  else
    update public.products set name = btrim(p_name), brand = coalesce(btrim(p_brand), ''), sku = v_sku,
      category = v_category, description = nullif(btrim(p_description), ''), status = p_status,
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

commit;
