-- Permissões explícitas para as tabelas que dependiam do GRANT automático do Supabase.
-- Projetos Supabase novos não concedem acesso a tabelas novas por padrão; sem isto o
-- admin não grava banners, promoções, cupons e configurações ("Sem permissão para salvar").
-- O que cada usuário pode ver ou alterar continua decidido pelas regras RLS de cada tabela.
begin;

-- Banners da home: visitante lê os ativos; admin gerencia (RLS).
grant select on table public.homepage_hero_slides to anon;
grant select, insert, update, delete on table public.homepage_hero_slides to authenticated;
grant all on table public.homepage_hero_slides to service_role;

-- Promoções e cupons: só admin (RLS); o checkout valida no servidor.
grant select, insert, update, delete on table public.marketing_coupons to authenticated;
grant select, insert, update, delete on table public.marketing_promotions to authenticated;
grant select, insert, update, delete on table public.marketing_promotion_categories to authenticated;
grant select, insert, update, delete on table public.marketing_promotion_products to authenticated;
grant all on table public.marketing_coupons to service_role;
grant all on table public.marketing_promotions to service_role;
grant all on table public.marketing_promotion_categories to service_role;
grant all on table public.marketing_promotion_products to service_role;

-- Configurações: visitante lê só a confirmação de estoque; admin gerencia (RLS).
grant select on table public.platform_settings to anon;
grant select, insert, update, delete on table public.platform_settings to authenticated;
grant all on table public.platform_settings to service_role;

-- Usadas só pelo servidor (chave service_role).
grant all on table public.admin_user_permissions to service_role;
grant all on table public.shipping_provider_credentials to service_role;

commit;
