-- recompute_variant_cost() with a negative opening balance: it must not divide by zero, and the
-- quantity behind the average must not go negative. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000c0', 'pgtap-cost', 1);
insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c0', 1, false),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c0', 1, false),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000c0', 1, false),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000c0', 1, false);

select ok(not has_function_privilege('anon', 'public.recompute_variant_cost(uuid, timestamptz)', 'EXECUTE'),
  'anon cannot execute recompute_variant_cost(uuid, timestamptz)');
select ok(not has_function_privilege('authenticated', 'public.recompute_variant_cost(uuid, timestamptz)', 'EXECUTE'),
  'authenticated cannot execute recompute_variant_cost(uuid, timestamptz)');

-- Only the replay is under test: write the ledger rows directly, without the stock triggers.
set local session_replication_role = replica;
insert into public.variant_costs (variant_id, opening_cost) values
  ('00000000-0000-4000-8000-0000000000c1', 4),
  ('00000000-0000-4000-8000-0000000000c2', 4),
  ('00000000-0000-4000-8000-0000000000c3', 4),
  ('00000000-0000-4000-8000-0000000000c4', 4);
insert into public.stock_movements (variant_id, quantity_delta, reason, posting_date) values
  ('00000000-0000-4000-8000-0000000000c1', 10, 'opening_balance', '2026-01-01'),
  ('00000000-0000-4000-8000-0000000000c2', 5, 'goods_receipt', '2026-01-01'),
  ('00000000-0000-4000-8000-0000000000c2', -5, 'opening_balance', '2026-01-02'),
  ('00000000-0000-4000-8000-0000000000c3', -3, 'opening_balance', '2026-01-01'),
  ('00000000-0000-4000-8000-0000000000c4', 5, 'goods_receipt', '2026-01-01'),
  ('00000000-0000-4000-8000-0000000000c4', -5, 'goods_receipt', '2026-01-02');
set local session_replication_role = origin;

select lives_ok(
  $$select public.recompute_variant_cost('00000000-0000-4000-8000-0000000000c1')$$,
  'control: an ordinary opening balance replays');
select results_eq(
  $$select running_cost_basis_qty, running_avg_cost from public.stock_movement_costs
    where variant_id = '00000000-0000-4000-8000-0000000000c1'$$,
  $$values (10::numeric, 4::numeric)$$, 'control: its basis is 10 at an average of 4');

select lives_ok(
  $$select public.recompute_variant_cost('00000000-0000-4000-8000-0000000000c2')$$,
  'an opening balance that brings the basis to exactly zero does not divide by zero');
select results_eq(
  $$select running_cost_basis_qty, running_avg_cost from public.stock_movement_costs
    where variant_id = '00000000-0000-4000-8000-0000000000c2' and quantity_delta = -5$$,
  $$values (0::numeric, 4::numeric)$$, 'the basis is 0 and the average is the opening cost');

select lives_ok(
  $$select public.recompute_variant_cost('00000000-0000-4000-8000-0000000000c3')$$,
  'a negative first opening balance replays');
select is(
  (select running_cost_basis_qty from public.stock_movement_costs
   where variant_id = '00000000-0000-4000-8000-0000000000c3'),
  0::numeric, 'a negative opening balance leaves the basis at 0, not negative');

select lives_ok(
  $$select public.recompute_variant_cost('00000000-0000-4000-8000-0000000000c4')$$,
  'goods_receipt +5 then -5 does not divide by zero');
select results_eq(
  $$select running_cost_basis_qty, running_avg_cost from public.stock_movement_costs
    where variant_id = '00000000-0000-4000-8000-0000000000c4' and quantity_delta = -5$$,
  $$values (0::numeric, 0::numeric)$$, 'the -5 row has basis 0 and average 0');

select * from finish();
rollback;
