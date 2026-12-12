-- Histórico da Central: cada ação do super admin numa loja (suspender, reativar, estender o
-- teste, mudar o plano...) fica registrada com quem fez, quando e o motivo.
begin;

create table public.platform_store_log (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  actor_id uuid default auth.uid(),
  actor_email text,
  action text not null constraint platform_store_log_action check (length(action) between 2 and 60),
  detail text not null default '' constraint platform_store_log_detail check (length(detail) <= 500),
  created_at timestamptz not null default now()
);
create index platform_store_log_store on public.platform_store_log (store_id, created_at desc);

alter table public.platform_store_log enable row level security;
create policy "platform admins read store log" on public.platform_store_log
  for select to authenticated using (public.is_platform_admin());
create policy "platform admins write store log" on public.platform_store_log
  for insert to authenticated
  with check (public.is_platform_admin() and actor_id = auth.uid());

revoke all on table public.platform_store_log from anon, authenticated;
grant select, insert on table public.platform_store_log to authenticated;
grant all on table public.platform_store_log to service_role;

commit;
