-- Mercado Pago por loja (OAuth): o token de acesso vence e é renovado pelo servidor. A conexão é
-- a mesma (os pedidos apontam para ela); só a credencial criptografada é trocada.
-- Também registra quando o lojista revoga o acesso no Mercado Pago.
begin;

alter table public.store_payment_audit drop constraint store_payment_audit_action;
alter table public.store_payment_audit add constraint store_payment_audit_action
  check (action in ('connected', 'replaced', 'disconnected', 'methods_changed', 'migrated',
    'tokens_refreshed', 'revoked'));

-- Troca só a credencial criptografada (qualquer situação: conexão trocada ou desconectada ainda
-- confirma os pedidos feitos com ela). Nunca grava o token no histórico.
create function public.store_payment_update_credentials(
  p_store uuid, p_connection uuid, p_ciphertext text, p_iv text, p_tag text, p_key_version integer
) returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  update public.store_payment_connections
     set credentials_ciphertext = p_ciphertext, credentials_iv = p_iv, credentials_tag = p_tag,
         credentials_key_version = p_key_version
   where id = p_connection and store_id = p_store;
  if not found then return false; end if;
  insert into public.store_payment_audit (store_id, connection_id, action)
  values (p_store, p_connection, 'tokens_refreshed');
  return true;
end;
$$;

-- O lojista tirou o acesso da Shopconect no Mercado Pago: a loja para de vender por ela.
create function public.store_payment_revoked(p_store uuid, p_connection uuid) returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  update public.store_payment_connections
     set status = 'disconnected', status_changed_at = now(), status_changed_by = null
   where id = p_connection and store_id = p_store and status = 'active';
  if not found then return false; end if;
  delete from public.store_payment_methods where store_id = p_store and connection_id = p_connection;
  insert into public.store_payment_audit (store_id, connection_id, action)
  values (p_store, p_connection, 'revoked');
  return true;
end;
$$;

revoke all on function public.store_payment_update_credentials(uuid, uuid, text, text, text, integer)
  from public, anon, authenticated;
revoke all on function public.store_payment_revoked(uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_payment_update_credentials(uuid, uuid, text, text, text, integer)
  to service_role;
grant execute on function public.store_payment_revoked(uuid, uuid) to service_role;

commit;
