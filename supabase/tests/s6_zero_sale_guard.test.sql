-- S6 zero-price till sale guard: allow_zero_price_sale default false, seller blocked (ST093), owner blocked unless
-- enabled (ST094) and given a reason note (ST095).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000e6f01', 's6-zero-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e6f02', 's6-zero-seller@example.invalid');
SET LOCAL session_replication_role = replica;
UPDATE public.users SET role = 'admin', store_role_id = null, phone = '+994501119001', full_name = 'Owner'
  WHERE id = '00000000-0000-4000-8000-0000000e6f01';
UPDATE public.users SET role = 'staff', store_role_id = public.ensure_default_store_role(store_id), phone = '+994501119002', full_name = 'Seller'
  WHERE id = '00000000-0000-4000-8000-0000000e6f02';
SET LOCAL session_replication_role = origin;

INSERT INTO public.products (id, slug, price) VALUES ('00000000-0000-4000-8000-0000000e6f10', 'pgtap-s6-zero', 20);
INSERT INTO public.product_variants (id, product_id, sku, price, is_default, track_stock)
VALUES ('00000000-0000-4000-8000-0000000e6f11', '00000000-0000-4000-8000-0000000e6f10', 'ZS-1', 20, true, true);
SELECT public.set_opening_cost('00000000-0000-4000-8000-0000000e6f11', 5, false);
SELECT public.set_variant_stock_safe('00000000-0000-4000-8000-0000000e6f11', 20, '00000000-0000-4000-8000-0000000e6f01');

CREATE FUNCTION pg_temp.zero_sale(p_id uuid, p_actor uuid, p_price numeric, p_discount numeric, p_note text)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(),
    'payments', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', GREATEST(p_price - p_discount, 0))),
    'note', p_note, 'displayed_total', GREATEST(p_price - p_discount, 0),
    'bundle_discount', 0, 'owner_discount', p_discount,
    'total_amount', GREATEST(p_price - p_discount, 0),
    'lines', jsonb_build_array(jsonb_build_object(
      'line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000e6f11', 'quantity', 1,
      'charged_unit_price', p_price, 'bundle_id', null, 'net_line_total', GREATEST(p_price - p_discount, 0)
    ))
  ), md5(p_id::text), p_actor);
$$;

SELECT is((public.counter_settings_effective(public.default_store_id())).allow_zero_price_sale, false,
  'allow_zero_price_sale defaults to false');

SELECT throws_ok(
  $$SELECT pg_temp.zero_sale('00000000-0000-4000-8000-0000000e6f21', '00000000-0000-4000-8000-0000000e6f02', 0, 0, 'gift')$$,
  'ST093', NULL, 'seller cannot ring up a 0.00 line');

SELECT throws_ok(
  $$SELECT pg_temp.zero_sale('00000000-0000-4000-8000-0000000e6f22', '00000000-0000-4000-8000-0000000e6f02', 20, 20, 'gift')$$,
  'ST093', NULL, 'seller cannot discount a sale down to 0.00');

SELECT throws_ok(
  $$SELECT pg_temp.zero_sale('00000000-0000-4000-8000-0000000e6f23', '00000000-0000-4000-8000-0000000e6f01', 0, 0, 'gift')$$,
  'ST094', NULL, 'owner cannot sell for 0.00 when allow_zero_price_sale is false');

INSERT INTO public.counter_settings (store_id, allow_zero_price_sale)
VALUES (public.default_store_id(), true)
ON CONFLICT (store_id) DO UPDATE SET allow_zero_price_sale = true;

SELECT throws_ok(
  $$SELECT pg_temp.zero_sale('00000000-0000-4000-8000-0000000e6f24', '00000000-0000-4000-8000-0000000e6f01', 0, 0, '   ')$$,
  'ST095', NULL, 'owner must provide a non-blank note for a 0.00 sale');

SELECT is(
  (pg_temp.zero_sale('00000000-0000-4000-8000-0000000e6f25', '00000000-0000-4000-8000-0000000e6f01', 0, 0, 'Promo gift'))->>'status',
  'posted', 'owner posts a 0.00 sale when enabled and accompanied by a reason');

SELECT * FROM finish();
ROLLBACK;
