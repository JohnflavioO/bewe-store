-- Pagamento por loja (PR 1): cada loja recebe as vendas na conta do próprio lojista.
--
-- Este é o fluxo da LOJA (consumidor final -> lojista). A cobrança da Central (plano e
-- implantação -> Shopconect) continua em platform_secrets e não é tocada aqui.
--
-- - store_payment_connections: conexões da loja com um provedor. Versionadas: trocar a
--   credencial cria uma conexão nova e marca a anterior como "replaced"; desconectar marca
--   "disconnected". A credencial fica só criptografada (AES-256-GCM, feito no servidor), com IV,
--   tag e versão da chave gravados junto. Nenhum acesso pelo navegador (sem grants, sem policies).
-- - store_payment_methods: qual conexão atende cada forma (Pix, cartão, boleto) — uma por forma.
--   O banco garante que a conexão é da mesma loja (chave estrangeira composta).
-- - store_payment_audit: quem conectou, trocou, desconectou ou migrou, e quando. Sem credencial.
-- - orders.payment_connection_id: a conexão usada no pedido. O banco garante que é da mesma
--   loja e do mesmo provedor do pedido. Pedido antigo confirma sempre com a conexão gravada nele.
-- - Funções só para o servidor (service_role): conectar/trocar, desconectar, escolher formas e
--   migrar a conexão antiga (variáveis do servidor) de uma loja, de forma idempotente.
begin;

create table public.store_payment_connections (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  provider text not null
    constraint store_payment_connections_provider check (provider in ('infinitepay', 'mercadopago', 'pagarme')),
  environment text not null
    constraint store_payment_connections_environment check (environment in ('test', 'production')),
  status text not null default 'active'
    constraint store_payment_connections_status check (status in ('active', 'replaced', 'disconnected')),
  source text not null default 'manual'
    constraint store_payment_connections_source check (source in ('manual', 'oauth', 'legacy_env')),
  -- Identificação pública da conta (ex.: InfiniteTag, nome da conta). Nunca é segredo.
  account_label text constraint store_payment_connections_label check (length(account_label) <= 120),
  -- Final da credencial para a tela (ex.: "a3f9").
  secret_last4 text constraint store_payment_connections_last4 check (secret_last4 ~ '^[A-Za-z0-9]{0,4}$'),
  credentials_ciphertext text not null,
  credentials_iv text not null,
  credentials_tag text not null,
  credentials_key_version integer not null constraint store_payment_connections_key_version check (credentials_key_version > 0),
  replaced_by uuid references public.store_payment_connections(id),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  status_changed_by uuid references auth.users(id) on delete set null,
  status_changed_at timestamptz,
  constraint store_payment_connections_scope unique (id, store_id, provider),
  constraint store_payment_connections_store unique (id, store_id)
);
comment on table public.store_payment_connections is
  'Conexões de pagamento da LOJA (vendas ao consumidor). Credencial só criptografada. Só o servidor lê.';
-- Uma conexão ativa por provedor em cada loja.
create unique index store_payment_connections_one_active
  on public.store_payment_connections (store_id, provider) where status = 'active';
-- A migração das variáveis antigas acontece no máximo uma vez por loja e provedor.
create unique index store_payment_connections_one_legacy
  on public.store_payment_connections (store_id, provider) where source = 'legacy_env';

create table public.store_payment_methods (
  store_id uuid not null references public.stores(id) on delete cascade,
  method text not null constraint store_payment_methods_method check (method in ('pix', 'credit_card', 'boleto')),
  connection_id uuid not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (store_id, method),
  constraint store_payment_methods_same_store foreign key (connection_id, store_id)
    references public.store_payment_connections (id, store_id) on delete cascade
);
comment on table public.store_payment_methods is
  'Qual conexão da loja atende cada forma de pagamento. Uma por forma; sempre da mesma loja.';

create table public.store_payment_audit (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  connection_id uuid references public.store_payment_connections(id) on delete set null,
  action text not null
    constraint store_payment_audit_action check (action in ('connected', 'replaced', 'disconnected', 'methods_changed', 'migrated')),
  actor_id uuid references auth.users(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index store_payment_audit_store on public.store_payment_audit (store_id, created_at desc);
comment on table public.store_payment_audit is 'Histórico das conexões de pagamento da loja. Nunca guarda credencial.';

-- Pedido guarda a conexão usada; o banco garante mesma loja e mesmo provedor.
alter table public.orders add column payment_connection_id uuid;
alter table public.orders add constraint orders_payment_connection_scope
  foreign key (payment_connection_id, store_id, provider)
  references public.store_payment_connections (id, store_id, provider);
create index orders_payment_connection on public.orders (payment_connection_id);

-- Nenhum acesso pelo navegador: sem grants para anon/authenticated e RLS sem policies.
alter table public.store_payment_connections enable row level security;
alter table public.store_payment_methods enable row level security;
alter table public.store_payment_audit enable row level security;
revoke all on table public.store_payment_connections, public.store_payment_methods,
  public.store_payment_audit from public, anon, authenticated;
grant all on table public.store_payment_connections, public.store_payment_methods,
  public.store_payment_audit to service_role;

-- Conectar (ou trocar) -----------------------------------------------------------------------
-- A conexão ativa anterior do mesmo provedor vira "replaced" e as formas que ela atendia
-- passam para a nova. Pedidos antigos continuam apontando para a conexão deles.
create function public.store_payment_connect(
  p_store uuid, p_provider text, p_environment text, p_id uuid, p_account_label text,
  p_secret_last4 text, p_ciphertext text, p_iv text, p_tag text, p_key_version integer,
  p_actor uuid, p_source text default 'manual'
) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_previous uuid;
begin
  select id into v_previous from public.store_payment_connections
   where store_id = p_store and provider = p_provider and status = 'active'
   for update;
  if v_previous is not null then
    update public.store_payment_connections
       set status = 'replaced', status_changed_at = now(), status_changed_by = p_actor
     where id = v_previous;
  end if;
  insert into public.store_payment_connections (id, store_id, provider, environment, source,
    account_label, secret_last4, credentials_ciphertext, credentials_iv, credentials_tag,
    credentials_key_version, created_by)
  values (p_id, p_store, p_provider, p_environment, p_source, nullif(p_account_label, ''),
    nullif(p_secret_last4, ''), p_ciphertext, p_iv, p_tag, p_key_version, p_actor);
  if v_previous is not null then
    update public.store_payment_connections set replaced_by = p_id where id = v_previous;
    update public.store_payment_methods
       set connection_id = p_id, updated_by = p_actor, updated_at = now()
     where store_id = p_store and connection_id = v_previous;
  end if;
  insert into public.store_payment_audit (store_id, connection_id, action, actor_id, detail)
  values (p_store, p_id, case when v_previous is null then 'connected' else 'replaced' end, p_actor,
    jsonb_build_object('provider', p_provider, 'environment', p_environment, 'previous', v_previous));
  return p_id;
end;
$$;

-- Desconectar: a loja para de vender por esta conexão na hora. Pedidos já criados continuam
-- confirmando com ela (pelo payment_connection_id gravado no pedido).
create function public.store_payment_disconnect(p_store uuid, p_connection uuid, p_actor uuid)
    returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  update public.store_payment_connections
     set status = 'disconnected', status_changed_at = now(), status_changed_by = p_actor
   where id = p_connection and store_id = p_store and status = 'active';
  if not found then return false; end if;
  delete from public.store_payment_methods where store_id = p_store and connection_id = p_connection;
  insert into public.store_payment_audit (store_id, connection_id, action, actor_id)
  values (p_store, p_connection, 'disconnected', p_actor);
  return true;
end;
$$;

-- Escolhe a conexão de uma forma de pagamento (null = nenhuma). Só conexão ativa da loja.
create function public.store_payment_set_method(
  p_store uuid, p_method text, p_connection uuid, p_actor uuid
) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if p_connection is null then
    delete from public.store_payment_methods where store_id = p_store and method = p_method;
  else
    if not exists (select 1 from public.store_payment_connections
                    where id = p_connection and store_id = p_store and status = 'active') then
      raise exception 'PAYMENT_CONNECTION_NOT_ACTIVE' using errcode = '22023';
    end if;
    insert into public.store_payment_methods (store_id, method, connection_id, updated_by)
    values (p_store, p_method, p_connection, p_actor)
    on conflict (store_id, method) do update
      set connection_id = excluded.connection_id, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.store_payment_audit (store_id, connection_id, action, actor_id, detail)
  values (p_store, p_connection, 'methods_changed', p_actor, jsonb_build_object('method', p_method));
end;
$$;

-- Migração da conexão antiga (variáveis do servidor) de uma loja. Idempotente: se a loja já
-- tem qualquer conexão desse provedor (migrada, trocada ou desconectada), não faz nada.
-- Também liga às formas indicadas e grava a conexão nos pedidos antigos da loja com esse
-- provedor e ainda sem conexão, para eles confirmarem sem ler as variáveis antigas.
create function public.store_payment_migrate_legacy(
  p_store uuid, p_provider text, p_environment text, p_id uuid, p_account_label text,
  p_secret_last4 text, p_ciphertext text, p_iv text, p_tag text, p_key_version integer,
  p_methods text[], p_actor uuid
) returns jsonb
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_existing uuid;
  v_orders integer;
  v_method text;
begin
  -- Trava por loja+provedor: duas execuções ao mesmo tempo não criam duas conexões.
  perform pg_advisory_xact_lock(hashtext('store_payment_migrate:' || p_store::text || ':' || p_provider));
  select id into v_existing from public.store_payment_connections
   where store_id = p_store and provider = p_provider
   order by created_at limit 1;
  if v_existing is not null then
    return jsonb_build_object('outcome', 'already_exists', 'connection_id', v_existing);
  end if;
  insert into public.store_payment_connections (id, store_id, provider, environment, source,
    account_label, secret_last4, credentials_ciphertext, credentials_iv, credentials_tag,
    credentials_key_version, created_by)
  values (p_id, p_store, p_provider, p_environment, 'legacy_env', nullif(p_account_label, ''),
    nullif(p_secret_last4, ''), p_ciphertext, p_iv, p_tag, p_key_version, p_actor);
  foreach v_method in array coalesce(p_methods, '{}'::text[]) loop
    insert into public.store_payment_methods (store_id, method, connection_id, updated_by)
    values (p_store, v_method, p_id, p_actor)
    on conflict (store_id, method) do nothing;
  end loop;
  update public.orders set payment_connection_id = p_id
   where store_id = p_store and provider = p_provider and payment_connection_id is null;
  get diagnostics v_orders = row_count;
  insert into public.store_payment_audit (store_id, connection_id, action, actor_id, detail)
  values (p_store, p_id, 'migrated', p_actor,
    jsonb_build_object('provider', p_provider, 'environment', p_environment, 'orders_linked', v_orders));
  return jsonb_build_object('outcome', 'migrated', 'connection_id', p_id, 'orders_linked', v_orders);
end;
$$;

revoke all on function public.store_payment_connect(uuid, text, text, uuid, text, text, text, text, text, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.store_payment_disconnect(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.store_payment_set_method(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.store_payment_migrate_legacy(uuid, text, text, uuid, text, text, text, text, text, integer, text[], uuid) from public, anon, authenticated;
grant execute on function public.store_payment_connect(uuid, text, text, uuid, text, text, text, text, text, integer, uuid, text) to service_role;
grant execute on function public.store_payment_disconnect(uuid, uuid, uuid) to service_role;
grant execute on function public.store_payment_set_method(uuid, text, uuid, uuid) to service_role;
grant execute on function public.store_payment_migrate_legacy(uuid, text, text, uuid, text, text, text, text, text, integer, text[], uuid) to service_role;

commit;
