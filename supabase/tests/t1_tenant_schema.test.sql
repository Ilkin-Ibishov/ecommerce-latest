-- pgTAP tests for Shared Multi-Tenancy T1 (schema, composite FKs, uniqueness, counters, backfill).
BEGIN;

SELECT plan(14);

-- 1. Every ordinary/partitioned public table except stores has store_id uuid NOT NULL. The RBAC catalog
--    (permissions, role_templates, role_template_permissions; #537, rbac-v1.md §6.1) is global and read-only on purpose.
SELECT is_empty(
  $$
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relname <> 'stores'
    AND c.relname NOT IN ('permissions', 'role_templates', 'role_template_permissions')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_attribute a
      WHERE a.attrelid = c.oid
        AND a.attname = 'store_id'
        AND a.atttypid = 'uuid'::regtype
        AND a.attnotnull = true
        AND NOT a.attisdropped
    )
  $$,
  'every public table except stores has store_id uuid NOT NULL'
);

-- 2. Every public table except stores has a BEFORE UPDATE trigger calling trg_guard_store_id_immutable
SELECT is_empty(
  $$
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relname <> 'stores'
    AND c.relname NOT IN ('permissions', 'role_templates', 'role_template_permissions')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_trigger t
      JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = c.oid
        AND NOT t.tgisinternal
        AND p.proname = 'trg_guard_store_id_immutable'
    )
  $$,
  'every public table except stores has immutable store_id trigger'
);

-- 3. Every public.* FK referencing a public.* table (except stores) includes store_id
SELECT is_empty(
  $$
  SELECT con.conname
  FROM pg_constraint con
  JOIN pg_class src ON src.oid = con.conrelid
  JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
  JOIN pg_class ref ON ref.oid = con.confrelid
  JOIN pg_namespace ref_ns ON ref_ns.oid = ref.relnamespace
  WHERE con.contype = 'f'
    AND src_ns.nspname = 'public'
    AND ref_ns.nspname = 'public'
    AND ref.relname <> 'stores'
    AND ref.relname NOT IN ('permissions', 'role_templates')
    AND src.relname <> 'role_template_permissions'
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
      WHERE k.ord = 1 AND a.attname = 'store_id'
    )
  $$,
  'every public-to-public foreign key (except -> stores) is composite starting with store_id'
);

-- 4. New tables have RLS enabled
SELECT is_empty(
  $$
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('stores', 'store_domains', 'store_counters')
    AND NOT c.relrowsecurity
  $$,
  'stores, store_domains, and store_counters all have RLS enabled'
);

-- Create two isolated test stores
INSERT INTO public.stores (id, slug, status) VALUES
  ('11111111-1111-4111-8111-111111111111', 't1-store-a', 'active'),
  ('22222222-2222-4222-8222-222222222222', 't1-store-b', 'active');

-- 5 & 6. Per-store atomic counter isolation
SELECT is(
  public.next_store_counter('11111111-1111-4111-8111-111111111111', 'counter_sale_number'),
  1::bigint,
  'store A counter starts at 1'
);
SELECT is(
  public.next_store_counter('11111111-1111-4111-8111-111111111111', 'counter_sale_number'),
  2::bigint,
  'store A counter increments to 2'
);
SELECT is(
  public.next_store_counter('22222222-2222-4222-8222-222222222222', 'counter_sale_number'),
  1::bigint,
  'store B counter starts independently at 1'
);

-- 7. Two stores can hold identical slugs, SKUs, codes, keys, and brand names
SELECT lives_ok(
  $$
  INSERT INTO public.categories (id, store_id, slug) VALUES
    ('aaaaaaaa-0001-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'same-cat'),
    ('bbbbbbbb-0001-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'same-cat');
  INSERT INTO public.products (id, store_id, slug, sku, price) VALUES
    ('aaaaaaaa-0002-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'same-prod', 'SAME-SKU', 10),
    ('bbbbbbbb-0002-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'same-prod', 'SAME-SKU', 20);
  INSERT INTO public.coupons (store_id, code, discount_type, discount_value) VALUES
    ('11111111-1111-4111-8111-111111111111', 'SAVE10', 'percentage', 10),
    ('22222222-2222-4222-8222-222222222222', 'SAVE10', 'percentage', 10);
  INSERT INTO public.store_settings (store_id, key, value) VALUES
    ('11111111-1111-4111-8111-111111111111', 't1_key', 'a'),
    ('22222222-2222-4222-8222-222222222222', 't1_key', 'b');
  INSERT INTO public.payment_methods (store_id, code, label) VALUES
    ('11111111-1111-4111-8111-111111111111', 'cash', 'Cash A'),
    ('22222222-2222-4222-8222-222222222222', 'cash', 'Cash B');
  $$,
  'two stores can hold identical slugs, SKUs, coupon codes, setting keys, and payment method codes'
);

-- 8. Cross-store FK insert refused (23503)
SELECT throws_ok(
  $$
  INSERT INTO public.product_variants (store_id, product_id, sku, price, on_hand)
  VALUES ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-0002-4000-8000-000000000001', 'CROSS-SKU', 10, 0)
  $$,
  '23503',
  NULL,
  'cross-store foreign key insert is refused with 23503'
);

-- 9. Changing store_id on an existing row is refused (42501)
SELECT throws_ok(
  $$
  UPDATE public.products
  SET store_id = '22222222-2222-4222-8222-222222222222'
  WHERE id = 'aaaaaaaa-0002-4000-8000-000000000001'
  $$,
  '42501',
  NULL,
  'changing store_id on an existing row is refused with 42501'
);

-- 10 & 11. ON DELETE SET NULL (<col>) preserves store_id when parent is deleted
INSERT INTO public.categories (id, store_id, slug, parent_id)
VALUES ('aaaaaaaa-0003-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'child-cat', 'aaaaaaaa-0001-4000-8000-000000000001');

SELECT lives_ok(
  $$ DELETE FROM public.categories WHERE id = 'aaaaaaaa-0001-4000-8000-000000000001' $$,
  'deleting parent category succeeds with ON DELETE SET NULL (parent_id)'
);

SELECT is(
  (SELECT store_id::text || ':' || COALESCE(parent_id::text, 'NULL') FROM public.categories WHERE id = 'aaaaaaaa-0003-4000-8000-000000000001'),
  '11111111-1111-4111-8111-111111111111:NULL',
  'child category keeps store_id and sets only parent_id to NULL'
);

-- 12. Security: anon and authenticated cannot execute next_store_counter
SELECT is(
  has_function_privilege('anon', 'public.next_store_counter(uuid, text)', 'EXECUTE'),
  false,
  'anon cannot execute next_store_counter'
);
SELECT is(
  has_function_privilege('authenticated', 'public.next_store_counter(uuid, text)', 'EXECUTE'),
  false,
  'authenticated cannot execute next_store_counter'
);

SELECT * FROM finish();
ROLLBACK;
