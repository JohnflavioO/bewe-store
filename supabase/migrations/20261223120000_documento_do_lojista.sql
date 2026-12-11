-- CPF ou CNPJ de quem paga a Shopconect (vai preenchido no pagamento da Stone).
-- Fica em store_subscriptions, que só a própria loja e a Central leem (stores é pública).
begin;

alter table public.store_subscriptions
  add column billing_document text
    constraint store_subscriptions_billing_document check (billing_document ~ '^([0-9]{11}|[0-9]{14})$');
comment on column public.store_subscriptions.billing_document is
  'CPF (11 dígitos) ou CNPJ (14 dígitos) do lojista, só números, para a cobrança da Shopconect.';

drop function public.create_my_store(text, text, uuid, boolean);
create function public.create_my_store(p_name text, p_slug text, p_plan uuid,
                                       p_setup boolean default false, p_document text default null)
    returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid; v_trial integer; v_fee numeric(10,2); v_doc text;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para criar a loja.' using errcode = '42501';
  end if;
  -- Uma loja por conta no cadastro (mais lojas, só pela Central).
  if exists (select 1 from public.store_members where user_id = auth.uid()) then
    raise exception 'Esta conta já administra uma loja.' using errcode = '23505';
  end if;
  v_doc := nullif(regexp_replace(coalesce(p_document, ''), '[^0-9]', '', 'g'), '');
  if v_doc is not null and v_doc !~ '^([0-9]{11}|[0-9]{14})$' then
    raise exception 'Informe um CPF ou CNPJ válido.' using errcode = '22023';
  end if;
  select trial_days, setup_fee into v_trial, v_fee from public.plans where id = p_plan and is_active;
  if v_trial is null then
    raise exception 'Escolha um plano válido.' using errcode = '22023';
  end if;
  if not public.store_slug_available(p_slug) then
    raise exception 'Esse endereço não está disponível.' using errcode = '23505';
  end if;
  insert into public.stores (name, slug) values (btrim(p_name), p_slug) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, auth.uid(), 'owner');
  insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at, setup_fee_status,
                                          setup_fee_amount, billing_document)
  values (v_store, p_plan, case when v_trial > 0 then 'trialing' else 'active' end,
          case when v_trial > 0 then now() + make_interval(days => v_trial) end,
          case when coalesce(p_setup, false) and v_fee > 0 then 'pending' else 'none' end,
          case when coalesce(p_setup, false) and v_fee > 0 then v_fee end,
          v_doc)
  on conflict (store_id) do update set plan_id = excluded.plan_id, status = excluded.status,
    trial_ends_at = excluded.trial_ends_at, setup_fee_status = excluded.setup_fee_status,
    setup_fee_amount = excluded.setup_fee_amount, billing_document = excluded.billing_document;
  return v_store;
end $$;
revoke all on function public.create_my_store(text, text, uuid, boolean, text) from public;
grant execute on function public.create_my_store(text, text, uuid, boolean, text) to authenticated, service_role;

commit;
