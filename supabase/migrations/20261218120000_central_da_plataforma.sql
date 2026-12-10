-- Fase 2 da plataforma de lojas: a Central do super admin.
-- Funções que só o super admin (platform_admins) pode chamar:
-- - platform_stores_overview(): lojas com números, equipe e endereços;
-- - platform_add_store_member(loja, e-mail, papel): dá acesso ao painel da loja a uma conta existente;
-- - platform_remove_store_member(loja, usuário): tira o acesso.
-- Criar loja e mudar o status são gravações diretas, já liberadas ao super admin pelas regras.
begin;

create function public.platform_stores_overview()
    returns table(id uuid, slug text, name text, status text, created_at timestamptz,
                  products integer, published_products integer, paid_orders integer,
                  paid_total numeric, members jsonb, domains text[])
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
              from public.store_domains d where d.store_id = s.id), '{}')
  from public.stores s
  order by s.created_at;
end $$;

create function public.platform_add_store_member(p_store uuid, p_email text, p_role text default 'admin')
    returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_user uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'admin') then
    raise exception 'Papel inválido' using errcode = '22023';
  end if;
  if not exists (select 1 from public.stores where id = p_store) then
    raise exception 'Loja não encontrada' using errcode = 'P0002';
  end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then
    raise exception 'Nenhuma conta com esse e-mail. Peça para a pessoa criar a conta no site primeiro.'
      using errcode = 'P0002';
  end if;
  insert into public.store_members (store_id, user_id, role) values (p_store, v_user, p_role)
  on conflict (store_id, user_id) do update set role = excluded.role;
end $$;

create function public.platform_remove_store_member(p_store uuid, p_user uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  delete from public.store_members where store_id = p_store and user_id = p_user;
end $$;

revoke all on function public.platform_stores_overview() from public;
revoke all on function public.platform_add_store_member(uuid, text, text) from public;
revoke all on function public.platform_remove_store_member(uuid, uuid) from public;
grant execute on function public.platform_stores_overview() to authenticated, service_role;
grant execute on function public.platform_add_store_member(uuid, text, text) to authenticated, service_role;
grant execute on function public.platform_remove_store_member(uuid, uuid) to authenticated, service_role;

-- A Central muda nome e status; a data de alteração acompanha.
create function public.touch_store_updated_at() returns trigger
    language plpgsql
    set search_path to 'pg_catalog'
    as $$ begin new.updated_at := now(); return new; end $$;
create trigger stores_touch_updated_at before update on public.stores
  for each row execute function public.touch_store_updated_at();

commit;
