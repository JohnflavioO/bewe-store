# Bewe Store

Loja virtual da Bewe Acessórios. Repositório independente (sem Lovable); mudanças só por PR.

## Architecture

- Data access goes through `src/services/*` (`ApiError` from `src/lib/api.ts` for user-facing errors); prices, permissions and discounts are decided by the server, never computed in the frontend.
- Public frontend configuration goes in the project-root `.env` with the `VITE_` prefix (read only through `src/lib/api.ts`); real secrets never go there — they stay server-side.
- The catalog is read only from Supabase through `src/services/catalog.ts` → `src/services/supabaseCatalog.ts`; there is no demo fallback, real errors propagate. Admin product writes go through the `admin_save_product` RPC.
- The database schema lives in `supabase/migrations/` (baseline + future migrations) and is tested in PGlite by `supabase/tests/baseline.test.ts`.
- The own Supabase client lives in `src/lib/supabase.ts` (`getSupabase()`, public key from `VITE_SUPABASE_*` in root `.env`); never put secret/service_role keys in the frontend, and services migrate to it one at a time.
- Payments live in `src/server/payments/` (server-only, provider-agnostic core + Pagar.me adapter); the webhook re-queries the provider and calls the 0005 RPCs with the service key, and stays 503 unless PAYMENTS_ENABLED=true with an sk_test_ key.
