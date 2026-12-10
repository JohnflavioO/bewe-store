// @vitest-environment node
// Aplica a migration base num Postgres em memória (PGlite) e testa os fluxos principais da loja.
// Não toca em banco real. Os "stubs" imitam o mínimo do Supabase (roles, auth, storage).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(__dirname, "../migrations");

const SUPABASE_STUB = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now());
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  -- Sem privilégios automáticos no schema public, como nos projetos Supabase novos:
  -- cada tabela precisa de GRANT explícito na migration.
`;

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CUSTOMER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let db: PGlite;

/** Executa como um usuário logado (role authenticated + auth.uid()) ou como visitante (anon). */
async function as<T>(who: string | "anon", sql: string, params: unknown[] = []) {
  await db.exec(
    who === "anon"
      ? "set role anon; select set_config('request.jwt.claim.sub', '', false);"
      : `set role authenticated; select set_config('request.jwt.claim.sub', '${who}', false);`,
  );
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function saveProduct(who: string, name: string, price: number) {
  const rows = await as<{ id: string }>(
    who,
    `select public.admin_save_product(null, $1, 'Bewe', null, 'Óculos', null, 'published', $2, null, 0.2, 5, 15, 5) as id`,
    [name, price],
  );
  return rows[0]!.id;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) await db.exec(readFileSync(path.join(MIGRATIONS, f), "utf8"));
  await db.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@bewe.test'), ('${CUSTOMER}', 'cliente@bewe.test'), ('${OTHER}', 'outro@bewe.test');
    insert into public.user_roles (user_id, role) values ('${ADMIN}', 'admin');
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("migration base da Bewe", () => {
  it("não tem nenhum objeto de afiliado ou revenda", async () => {
    const leftovers = await db.query<{ name: string }>(`
      select table_name as name from information_schema.tables where table_schema = 'public'
        and table_name ~* '(affiliate|reseller|revend|afiliad|link_clicks)'
      union all
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname ~* '(affiliate|reseller)' or p.prosrc ~* '(affiliate|reseller|revendedor)')
      union all
      select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'app_role' and e.enumlabel <> 'admin'
    `);
    expect(leftovers.rows).toEqual([]);
  });

  it("cria os buckets de imagem e as configurações iniciais", async () => {
    const buckets = await db.query<{ id: string }>("select id from storage.buckets order by id");
    expect(buckets.rows.map((b) => b.id)).toEqual(["homepage-banners", "product-images"]);
    const company = await one<{ trade_name: string }>("select trade_name from public.platform_company_profile");
    expect(company?.trade_name).toBe("Bewe Acessórios");
    const loyalty = await one<{ enabled: boolean }>("select enabled from public.loyalty_settings");
    expect(loyalty?.enabled).toBe(true);
  });

  it("só admin cadastra produto, e o visitante vê o produto publicado com preço", async () => {
    await expect(saveProduct(CUSTOMER, "Tentativa", 10)).rejects.toThrow(/administrativo/);
    const id = await saveProduct(ADMIN, "Óculos Aurora", 129.9);
    await as(ADMIN, "select public.set_product_stock($1, 5, true)", [id]);
    const visible = await as<{ name: string; customer_price: string }>(
      "anon",
      `select p.name, pr.customer_price from public.products p join public.product_prices pr on pr.product_id = p.id where p.id = $1`,
      [id],
    );
    expect(visible).toEqual([{ name: "Óculos Aurora", customer_price: "129.90" }]);
  });

  it("cria pedido pelo preço ao cliente, paga, baixa estoque e gera pontos", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Brisa", 100);
    await as(ADMIN, "select public.set_product_stock($1, 3, true)", [productId]);
    const items = JSON.stringify([{ product_id: productId, qty: 2 }]);
    const key = "11111111-1111-4111-8111-111111111111";

    const order = await one<{ id: string }>("select public.create_order($1, $2, $3::jsonb) as id", [CUSTOMER, key, items]);
    const again = await one<{ id: string }>("select public.create_order($1, $2, $3::jsonb) as id", [CUSTOMER, key, items]);
    expect(again?.id).toBe(order?.id);
    const created = await one<{ total: string; status: string }>("select total, status from public.orders where id = $1", [order?.id]);
    expect(created).toEqual({ total: "200.00", status: "pending_payment" });

    await expect(
      one("select public.create_order($1, gen_random_uuid(), $2::jsonb)", [CUSTOMER, JSON.stringify([{ product_id: productId, qty: 9 }])]),
    ).rejects.toThrow(/estoque insuficiente/);

    const paid = await one<{ s: string }>(
      "select public.apply_payment_status($1, 'infinitepay', 'charge-1', 'paid', 'event-1', 200) as s",
      [order?.id],
    );
    expect(paid?.s).toBe("paid");
    const stock = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(stock?.stock_quantity).toBe(1);
    const earned = await one<{ points: number }>(
      "select points from public.loyalty_points_ledger where order_id = $1 and kind = 'earn'",
      [order?.id],
    );
    expect(earned?.points).toBe(200);

    // RLS: o cliente vê o próprio pedido; outro cliente e visitantes não veem nada.
    expect(await as(CUSTOMER, "select id from public.orders where id = $1", [order?.id])).toHaveLength(1);
    expect(await as(OTHER, "select id from public.orders where id = $1", [order?.id])).toHaveLength(0);
    await expect(as("anon", "select id from public.orders")).rejects.toThrow(/permission denied/);
  });

  it("aplica desconto de pontos no pedido", async () => {
    await db.exec(
      `update public.loyalty_points_ledger set available_at = now() - interval '1 minute' where user_id = '${CUSTOMER}' and kind = 'earn'`,
    );
    const productId = await saveProduct(ADMIN, "Óculos Coral", 150);
    await as(ADMIN, "select public.set_product_stock($1, 2, true)", [productId]);
    const order = await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      CUSTOMER,
      JSON.stringify([{ product_id: productId, qty: 1 }]),
    ]);
    const used = await one<{ points_used: number; discount: string }>(
      "select * from public.apply_loyalty_redemption($1, $2, 200)",
      [order?.id, CUSTOMER],
    );
    // Teto de 20% do subtotal (R$ 30) = 3000 pontos; o cliente tem 200, então usa os 200 (R$ 2,00).
    expect(used).toEqual({ points_used: 200, discount: "2.00" });
    const total = await one<{ total: string }>("select total from public.orders where id = $1", [order?.id]);
    expect(total?.total).toBe("148.00");
  });
  it("cores: valida a lista, exige cor no pedido e baixa o estoque somando as cores", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Juno", 80);
    await as(ADMIN, "select public.set_product_stock($1, 3, true)", [productId]);
    // Lista inválida (cor sem código) é recusada pelo banco.
    await expect(
      as(ADMIN, "update public.products set color_options = $2::jsonb where id = $1", [
        productId,
        JSON.stringify([{ name: "Preto" }]),
      ]),
    ).rejects.toThrow(/products_color_options_valid/);
    // Ligar sem cores também não pode.
    await expect(
      as(ADMIN, "update public.products set colors_enabled = true where id = $1", [productId]),
    ).rejects.toThrow(/products_colors_enabled_needs_options/);
    const colors = [
      { name: "Preto", hex: "#111111", available: true },
      { name: "Tartaruga", hex: "#7a4a2a", available: true },
      { name: "Vermelho", hex: "#b91c1c", available: false },
    ];
    await as(ADMIN, "update public.products set colors_enabled = true, color_options = $2::jsonb where id = $1", [
      productId,
      JSON.stringify(colors),
    ]);
    // Cliente comum não altera cores.
    const touched = await as(CUSTOMER, "update public.products set colors_enabled = false where id = $1 returning id", [productId]);
    expect(touched).toHaveLength(0);

    const order = (items: unknown) =>
      one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [CUSTOMER, JSON.stringify(items)]);
    await expect(order([{ product_id: productId, qty: 1 }])).rejects.toThrow(/escolha a cor/);
    await expect(order([{ product_id: productId, qty: 1, color: "Vermelho" }])).rejects.toThrow(/cor indisponível/);
    await expect(order([{ product_id: productId, qty: 1, color: "Azul" }])).rejects.toThrow(/cor indisponível/);
    await expect(
      order([
        { product_id: productId, qty: 1, color: "Preto" },
        { product_id: productId, qty: 1, color: "Preto" },
      ]),
    ).rejects.toThrow(/duplicado/);
    // 2 pretos + 2 tartaruga = 4, acima do estoque 3.
    await expect(
      order([
        { product_id: productId, qty: 2, color: "Preto" },
        { product_id: productId, qty: 2, color: "Tartaruga" },
      ]),
    ).rejects.toThrow(/estoque insuficiente/);

    const ok = await order([
      { product_id: productId, qty: 2, color: "Preto" },
      { product_id: productId, qty: 1, color: "Tartaruga" },
    ]);
    const lines = await db.query<{ color: string; qty: number }>(
      "select color, qty from public.order_items where order_id = $1 order by color",
      [ok?.id],
    );
    expect(lines.rows).toEqual([
      { color: "Preto", qty: 2 },
      { color: "Tartaruga", qty: 1 },
    ]);
    const paid = await one<{ s: string }>(
      "select public.apply_payment_status($1, 'infinitepay', 'charge-cor', 'paid', 'event-cor', 240) as s",
      [ok?.id],
    );
    expect(paid?.s).toBe("paid");
    const stock = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(stock?.stock_quantity).toBe(0);
    // Estorno devolve as 3 unidades.
    await one("select public.apply_payment_status($1, 'infinitepay', 'charge-cor', 'refunded', 'event-cor-2', 240)", [ok?.id]);
    const back = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(back?.stock_quantity).toBe(3);
  });

  it("produto sem escolha de cor ignora a cor enviada", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Liso", 50);
    await as(ADMIN, "select public.set_product_stock($1, 2, true)", [productId]);
    const created = await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      CUSTOMER,
      JSON.stringify([{ product_id: productId, qty: 1, color: "Rosa" }]),
    ]);
    const line = await one<{ color: string | null }>("select color from public.order_items where order_id = $1", [created?.id]);
    expect(line?.color).toBeNull();
  });
  it("tema da loja: todos leem, só admin grava e as cores são validadas", async () => {
    const colors = { brand: "#1e3a8a", header: "#e8eef8", ink: "#0f172a", background: "#f8fafc" };
    const save = (who: string, value: unknown) =>
      as(
        who,
        `insert into public.storefront_theme (id, colors) values (1, $1::jsonb)
           on conflict (id) do update set colors = excluded.colors returning id`,
        [JSON.stringify(value)],
      );
    await expect(save(CUSTOMER, colors)).rejects.toThrow(/row-level security/);
    await expect(save(ADMIN, { ...colors, brand: "azul" })).rejects.toThrow(/storefront_theme_colors_valid/);
    await expect(save(ADMIN, { brand: "#111111" })).rejects.toThrow(/storefront_theme_colors_valid/);
    await expect(save(ADMIN, { ...colors, extra: "#111111" })).rejects.toThrow(/storefront_theme_colors_valid/);
    expect(await save(ADMIN, colors)).toEqual([{ id: 1 }]);
    const read = await as<{ colors: typeof colors }>("anon", "select colors from public.storefront_theme");
    expect(read).toEqual([{ colors }]);
    // Visitante não altera o tema.
    await expect(
      as("anon", "update public.storefront_theme set colors = colors"),
    ).rejects.toThrow(/permission denied/);
  });
  it("redes e WhatsApp: todos leem, só admin grava e os valores são validados", async () => {
    const save = (who: string, whatsapp: string, social: unknown) =>
      as(
        who,
        `insert into public.storefront_contact (id, whatsapp, social) values (1, $1, $2::jsonb)
           on conflict (id) do update set whatsapp = excluded.whatsapp, social = excluded.social
           returning id`,
        [whatsapp, JSON.stringify(social)],
      );
    const social = { instagram: "https://instagram.com/bewe" };
    await expect(save(CUSTOMER, "5511987654321", social)).rejects.toThrow(/row-level security/);
    await expect(save(ADMIN, "98765-4321", social)).rejects.toThrow(/storefront_contact_whatsapp/);
    await expect(save(ADMIN, "5511987654321", { instagram: "javascript:alert(1)" })).rejects.toThrow(
      /storefront_contact_social/,
    );
    await expect(save(ADMIN, "5511987654321", { orkut: "https://orkut.com/x" })).rejects.toThrow(
      /storefront_contact_social/,
    );
    expect(await save(ADMIN, "5511987654321", social)).toEqual([{ id: 1 }]);
    expect(
      await as("anon", "select whatsapp, whatsapp_position, social from public.storefront_contact"),
    ).toEqual([{ whatsapp: "5511987654321", whatsapp_position: "right", social }]);
    await expect(
      as("anon", "update public.storefront_contact set whatsapp = ''"),
    ).rejects.toThrow(/permission denied/);
  });
  it("SKU automático e cadastro de categorias", async () => {
    const save = (id: string | null, name: string, sku: string | null, category: string | null) =>
      as<{ id: string }>(
        ADMIN,
        `select public.admin_save_product($1, $2, 'Bewe', $3, $4, null, 'draft', 10, null, null, null, null, null) as id`,
        [id, name, sku, category],
      ).then((r) => r[0]!.id);
    const skuOf = async (id: string) =>
      (await one<{ sku: string }>("select sku from public.products where id = $1", [id]))!.sku;

    // Sem SKU: gera com as letras da categoria (sem acento) e número sequencial.
    const a = await save(null, "Cordão A", null, "Acessórios de Cabelo");
    expect(await skuOf(a)).toMatch(/^ACE-\d{5}$/);
    const b = await save(null, "Sem categoria", "  ", null);
    expect(await skuOf(b)).toMatch(/^PRD-\d{5}$/);
    // Editar com SKU em branco mantém o SKU atual; SKU informado é respeitado.
    const skuA = await skuOf(a);
    await save(a, "Cordão A2", null, "Acessórios de Cabelo");
    expect(await skuOf(a)).toBe(skuA);
    const c = await save(null, "Manual", "MEU-1", "acessórios de cabelo");
    expect(await skuOf(c)).toBe("MEU-1");

    // A categoria digitada entrou no cadastro uma vez só (sem diferenciar maiúsculas).
    const cats = await as<{ id: string; name: string }>(
      "anon",
      "select id, name from public.product_categories where lower(name) like 'acess%cabelo'",
    );
    expect(cats).toHaveLength(1);

    // Cliente não cria categoria; admin cria antes do produto.
    await expect(
      as(CUSTOMER, "insert into public.product_categories(name) values ('Pulseiras')"),
    ).rejects.toThrow(/row-level security/);
    await as(ADMIN, "insert into public.product_categories(name) values ('Pulseiras')");
    await expect(
      as(ADMIN, "insert into public.product_categories(name) values ('pulseiras ')"),
    ).rejects.toThrow();

    // Renomear atualiza os produtos; excluir com produtos é bloqueado.
    await as(ADMIN, "select public.admin_rename_category($1, 'Cabelo')", [cats[0]!.id]);
    const renamed = await one<{ n: number }>(
      "select count(*)::int as n from public.products where category = 'Cabelo'",
    );
    expect(renamed!.n).toBe(2);
    await expect(
      as(ADMIN, "select public.admin_delete_category($1)", [cats[0]!.id]),
    ).rejects.toThrow(/produto\(s\)/);
    await expect(
      as(CUSTOMER, "select public.admin_rename_category($1, 'X')", [cats[0]!.id]),
    ).rejects.toThrow(/administrativo/);
    const empty = await one<{ id: string }>(
      "select id from public.product_categories where name = 'Pulseiras'",
    );
    await as(ADMIN, "select public.admin_delete_category($1)", [empty!.id]);
  });
  it("admin grava banners, promoções e configurações; visitante lê só o público", async () => {
    const slide = await as<{ id: string }>(
      ADMIN,
      `insert into public.homepage_hero_slides (title, image_url, button_label, button_url, is_active)
       values ('Óculos & acessórios', 'https://cdn.example.com/b.jpg', 'Ver', '/catalogo', true) returning id`,
    );
    expect(slide).toHaveLength(1);
    expect(await as("anon", "select id from public.homepage_hero_slides")).toHaveLength(1);
    // Texto sobre a arte desligado por padrão (a arte já traz o texto).
    expect(await as("anon", "select show_text from public.homepage_hero_slides")).toEqual([
      { show_text: false },
    ]);
    await expect(
      as(CUSTOMER, "update public.homepage_hero_slides set title = 'x'").then(() =>
        one<{ title: string }>("select title from public.homepage_hero_slides"),
      ),
    ).resolves.toEqual({ title: "Óculos & acessórios" });
    for (const table of [
      "marketing_coupons",
      "marketing_promotions",
      "marketing_promotion_categories",
      "marketing_promotion_products",
      "platform_settings",
    ])
      await expect(as(ADMIN, `select count(*) from public.${table}`)).resolves.toHaveLength(1);
    expect(
      await as("anon", "select setting_key from public.platform_settings"),
    ).toEqual([{ setting_key: "manual_stock_confirmation" }]);
  });
});
