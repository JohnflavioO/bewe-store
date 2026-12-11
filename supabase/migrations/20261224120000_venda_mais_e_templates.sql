-- Recursos por plano (templates e Clube de pontos), template da vitrine e exclusão de loja.
-- - plans: allow_templates e allow_loyalty (o Venda+ libera os dois; o Essencial, nenhum).
-- - stores.template: template escolhido (classico, moderno, minimalista). Público como o resto da loja.
-- - store_features(loja): o que a loja pode usar e o template que a vitrine mostra.
--   O Clube de pontos ainda é um só (o da Bewê): por enquanto só a Bewê o tem ativo.
-- - set_my_store_template: o lojista troca o template (só se o plano permitir).
-- - platform_delete_store: a Central exclui uma loja sem pedidos (com pedidos, suspende).
begin;

alter table public.plans
  add column allow_templates boolean not null default false,
  add column allow_loyalty boolean not null default false;
comment on column public.plans.allow_templates is 'O lojista pode escolher o template da vitrine.';
comment on column public.plans.allow_loyalty is 'O plano inclui o Clube de pontos.';

alter table public.stores
  add column template text not null default 'classico'
    constraint stores_template check (template in ('classico', 'moderno', 'minimalista'));
comment on column public.stores.template is 'Template da vitrine escolhido pelo lojista.';

create function public.store_features(p_store uuid)
    returns table(templates boolean, loyalty boolean, template text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(p.allow_templates, false) or s.id = '00000000-0000-4000-8000-000000000001',
         -- Clube por loja ainda não existe: só a Bewê (loja nº 1) acumula pontos.
         s.id = '00000000-0000-4000-8000-000000000001',
         case when coalesce(p.allow_templates, false) or s.id = '00000000-0000-4000-8000-000000000001'
              then s.template else 'classico' end
    from public.stores s
    left join public.store_subscriptions sub on sub.store_id = s.id
    left join public.plans p on p.id = sub.plan_id
   where s.id = p_store
$$;
revoke all on function public.store_features(uuid) from public;
grant execute on function public.store_features(uuid) to anon, authenticated, service_role;

create function public.set_my_store_template(p_template text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.my_admin_store_id();
begin
  if v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Esta conta não administra nenhuma loja.' using errcode = '42501';
  end if;
  if p_template not in ('classico', 'moderno', 'minimalista') then
    raise exception 'Template inválido.' using errcode = '22023';
  end if;
  if not (select templates from public.store_features(v_store)) then
    raise exception 'A troca de template faz parte do plano Venda+.' using errcode = '42501';
  end if;
  update public.stores set template = p_template where id = v_store;
end $$;
revoke all on function public.set_my_store_template(text) from public;
grant execute on function public.set_my_store_template(text) to authenticated, service_role;

create function public.platform_delete_store(p_store uuid, p_slug text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_slug text; t text;
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
  if p_store = '00000000-0000-4000-8000-000000000001' then
    raise exception 'A loja Bewê não pode ser excluída.' using errcode = '42501';
  end if;
  select slug into v_slug from public.stores where id = p_store;
  if v_slug is null then
    raise exception 'Loja não encontrada.' using errcode = 'P0002';
  end if;
  if v_slug is distinct from p_slug then
    raise exception 'Digite o endereço da loja para confirmar.' using errcode = '22023';
  end if;
  -- Vendas são histórico: loja com pedidos só pode ser suspensa.
  if exists (select 1 from public.orders where store_id = p_store) then
    raise exception 'Esta loja tem pedidos. Suspenda a loja em vez de excluir.' using errcode = '23503';
  end if;
  foreach t in array array[
    'loyalty_points_ledger', 'admin_user_access_audit', 'admin_user_permissions',
    'storefront_notifications', 'storefront_notification_settings', 'storefront_webchat',
    'storefront_theme', 'storefront_contact', 'shipping_provider_credentials', 'platform_settings',
    'platform_company_profile', 'loyalty_settings', 'marketing_promotions', 'marketing_coupons',
    'homepage_hero_slides', 'products', 'product_categories'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('delete from public.%I where store_id = $1', t) using p_store;
    end if;
  end loop;
  -- Assinatura, equipe, domínios e links de cobrança saem junto (on delete cascade).
  delete from public.stores where id = p_store;
end $$;
revoke all on function public.platform_delete_store(uuid, text) from public;
grant execute on function public.platform_delete_store(uuid, text) to authenticated, service_role;

commit;
