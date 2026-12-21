-- Tests for restored default rows and counter sale cash payment.
-- D1-D4 read the migrated rows; only D5 adds rows. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- D1: site_settings has exactly one row with the well-known id and allow_negative_stock is false
select results_eq(
  $$select id, allow_negative_stock from public.site_settings$$,
  $$values ('00000000-0000-0000-0000-000000000001'::uuid, false)$$,
  'D1: site_settings has exactly one row with default id and allow_negative_stock is false'
);

-- D2: payment_methods holds exactly the seven (code, active) pairs ordered by code (S6: kartdan karta and debt;
-- #407: installment)
select results_eq(
  $$select code, active from public.payment_methods order by code$$,
  $$values
    ('bank_transfer'::text, true),
    ('card'::text, true),
    ('card_to_card'::text, true),
    ('cash'::text, true),
    ('debt'::text, true),
    ('installment'::text, true),
    ('other'::text, false)$$,
  'D2: payment_methods holds exactly the seven (code, active) pairs ordered by code'
);

-- D3: system pages are exactly the three archived ones with published, show_in_footer, sort_order
select results_eq(
  $$select slug::text, published, show_in_footer, sort_order from public.pages where is_system = true order by sort_order$$,
  $$values
    ('delivery'::text, true, true, 0),
    ('returns'::text, true, true, 1),
    ('terms'::text, true, true, 2)$$,
  'D3: system pages are exactly the three archived ones'
);

-- D4: store_settings holds exactly the five (key, value) pairs
select results_eq(
  $$select key, value from public.store_settings order by key$$,
  $$values
    ('dead_stock_days'::text, '90'::text),
    ('low_stock_threshold'::text, '10'::text),
    ('reorder_min_sales'::text, '3'::text),
    ('reorder_target_days'::text, '60'::text),
    ('reorder_velocity_window_days'::text, '28'::text)$$,
  'D4: store_settings holds exactly the five (key, value) pairs'
);

-- D5: a counter sale paid in cash posts
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d0', 'cashier@example.invalid');

insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-0000000000d1', 'pt-counter-product', 10);

insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d1', 10, true);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-0000000000d1';

insert into public.stock_movements (variant_id, quantity_delta, reason, actor_id) values
  ('00000000-0000-4000-8000-0000000000d2', 5, 'opening_balance', '00000000-0000-4000-8000-0000000000d0');

-- #539: a counter sale needs counter.manage, so the cashier is a seller (the store's default role).
select public.set_user_role('00000000-0000-4000-8000-0000000000d0', '00000000-0000-4000-8000-0000000000d0', 'staff');
set local role service_role;
select is(
  (
    public.post_counter_sale(
      jsonb_build_object(
        'id', '00000000-0000-4000-8000-0000000000d3'::uuid,
        'sold_at', '2026-12-01T00:00:00Z',
        'payment_method', 'cash',
        'total_amount', 10.00,
        'displayed_total', 10.00,
        'lines', jsonb_build_array(
          jsonb_build_object(
            'line_no', 1,
            'variant_id', '00000000-0000-4000-8000-0000000000d2'::uuid,
            'quantity', 1,
            'charged_unit_price', 10.00,
            'bundle_id', null,
            'net_line_total', 10.00
          )
        )
      ),
      'hash-d5',
      '00000000-0000-4000-8000-0000000000d0'::uuid
    )->>'status'
  ),
  'posted',
  'D5: a counter sale paid in cash returns status posted'
);
reset role;
-- trg_counter_sale_payments_sum and trg_counter_sales_has_payments are deferred until commit,
-- and this test rolls back; force them to fire now so D5 proves the cash sale would commit.
select lives_ok(
  $$set constraints all immediate$$,
  'D5: the sale passes the checks that run at commit'
);

select * from finish();
rollback;
