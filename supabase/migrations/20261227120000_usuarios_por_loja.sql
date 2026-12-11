-- Tela "Usuários" do painel por loja.
-- O login é um só para a plataforma inteira (Supabase Auth), então o painel de uma loja não
-- pode listar todas as contas: mostra só a equipe da loja e os clientes que compraram ou têm
-- pontos nela. Só o servidor (service_role) chama a função, depois de conferir que quem pede
-- administra a loja.
begin;

create function public.store_accounts(p_store uuid)
    returns table(user_id uuid, email text, full_name text, created_at timestamptz,
      last_sign_in_at timestamptz, email_confirmed_at timestamptz, banned_until timestamptz,
      team_role text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with ids as (
    select m.user_id from public.store_members m where m.store_id = p_store
    union
    select o.user_id from public.orders o where o.store_id = p_store and o.user_id is not null
    union
    select l.user_id from public.loyalty_points_ledger l where l.store_id = p_store
  )
  select u.id, u.email::text,
         nullif(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
         u.created_at, u.last_sign_in_at, u.email_confirmed_at, u.banned_until,
         (select m.role from public.store_members m where m.store_id = p_store and m.user_id = u.id)
    from ids join auth.users u on u.id = ids.user_id
   order by u.created_at desc
$$;
revoke all on function public.store_accounts(uuid) from public;
grant execute on function public.store_accounts(uuid) to service_role;

commit;
