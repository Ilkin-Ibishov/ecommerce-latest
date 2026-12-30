-- Data invariants (#812): rules on money, stock and access that span rows or tables, so no row trigger holds them.
-- `pnpm db:invariants` runs this folder on the database the CI suites leave behind (integration, serial, E2E), after
-- verify_stock_integrity (ledger vs on hand, average-cost projection, movements with no cost row, holds past their
-- order's status, courier units), which these files do not repeat. Each query lists the rows that break its rule, so
-- a failure prints them; rule IDs are what the test bank links. Row rules (one row's math, unique keys, append-only
-- tables, the ST001 floor, composite store FKs, the order total trigger) are in the schema; catalog rules are in
-- supabase/tests (tenant_isolation_catalog, tenant_fk_has_store_id). Read-only, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- ── Stock (rules §3) ──────────────────────────────────────────────────────────────────────────────────────────────
select is_empty($$
  select v.id, v.on_hand, p.kind
  from public.product_variants v join public.products p on p.id = v.product_id
  where v.on_hand < 0
    and (p.kind = 'bundle' or not exists (
      select 1 from public.stock_movements m where m.variant_id = v.id and m.negative_stock_override))
$$, 'STK-01 on hand is below 0 only after a movement the store''s negative-stock setting let through, never for a gift box');

-- store_id equality is held by FK stock_movement_costs_movement_id_fkey (ACC-01).
select is_empty($$
  select m.id, c.variant_id, c.quantity_delta
  from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id
  where c.variant_id <> m.variant_id or c.quantity_delta <> m.quantity_delta
$$, 'STK-02 a movement''s cost row has the movement''s own item and quantity');

select is_empty($$
  with c as (
    select variant_id, seq, quantity_delta, running_quantity,
      lag(running_quantity) over (partition by variant_id order by seq) as prev,
      row_number() over (partition by variant_id order by seq desc) as from_last
    from public.stock_movement_costs)
  select c.variant_id, c.seq, c.prev, c.quantity_delta, c.running_quantity, v.on_hand
  from c join public.product_variants v on v.id = c.variant_id
  where c.running_quantity <> coalesce(c.prev, 0) + c.quantity_delta
     or (c.from_last = 1 and c.running_quantity <> v.on_hand)
$$, 'STK-03 the cost ledger''s running quantity adds each movement once and ends at on hand');

select is_empty($$
  select m.id, m.reason, m.reference_type, m.reference_id
  from public.stock_movements m
  where m.reference_id is not null and not case m.reference_type
    when 'order' then exists (select 1 from public.orders d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'counter_sale' then exists (select 1 from public.counter_sales d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'goods_receipt_line' then exists (select 1 from public.goods_receipt_lines d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'stocktake' then exists (select 1 from public.stocktakes d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'customer_return' then exists (select 1 from public.customer_returns d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'reservation' then exists (select 1 from public.reservations d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_batch' then exists (select 1 from public.assembly_batches d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_confirm' then exists (select 1 from public.assembly_confirms d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_break' then exists (select 1 from public.assembly_breaks d where d.id::text = m.reference_id and d.store_id = m.store_id)
    else false end
$$, 'STK-04 a movement that names its document points at a document of a known kind in its own store (manual has none)');

select is_empty($$
  with ret as (
    select 'till' as kind, l.sale_id as id, l.line_no, l.quantity as sold, l.variant_id as line_variant,
      r.variant_id, r.quantity, h.sale_id, null::uuid as order_item_id
    from public.customer_return_lines r
    join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
    join public.counter_sale_lines l on l.sale_id = h.sale_id and l.line_no = r.line_no
    union all
    select 'order', i.id, null::integer, i.quantity, v.variant_id,
      r.variant_id, r.quantity, null::uuid, i.id
    from public.customer_return_lines r
    join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
    join public.order_items i on i.id = r.order_item_id
    join lateral public.order_item_variants(i.order_id) v on v.item_id = i.id
  ), line_boxes as (
    select kind, id, line_no, sold, line_variant, sale_id, order_item_id,
      coalesce(sum(quantity) filter (where variant_id = line_variant), 0) as boxes_returned
    from ret
    group by kind, id, line_no, sold, line_variant, sale_id, order_item_id
  ), parts as (
    select ret.kind, ret.id, ret.line_no, ret.variant_id, sum(ret.quantity) as returned,
      (select sum(sp.quantity) from public.sale_line_parts sp
       where sp.variant_id = ret.variant_id
         and ((ret.kind = 'till' and sp.sale_id = ret.sale_id and sp.line_no = ret.line_no)
           or (ret.kind = 'order' and sp.order_item_id = ret.order_item_id))) as per_box,
      b.sold, b.boxes_returned
    from ret
    join line_boxes b on b.kind = ret.kind and b.id = ret.id and b.line_no is not distinct from ret.line_no
    where ret.variant_id is distinct from ret.line_variant
    group by ret.kind, ret.id, ret.line_no, ret.sale_id, ret.order_item_id, ret.variant_id, b.sold, b.boxes_returned
  )
  select kind, id, line_no, line_variant as variant_id, sold, boxes_returned as returned
  from line_boxes
  where boxes_returned > sold
  union all
  select kind, id, line_no, variant_id, (sold - boxes_returned) * per_box, returned
  from parts
  where per_box is null or returned > (sold - boxes_returned) * per_box
$$, 'STK-05 a return line is the sale line''s item (or one of its box parts), and never more units than it sold');

select is_empty($$
  select r.id, r.variant_id, v.variant_id as line_variant, r.quantity, i.quantity as line_quantity
  from public.reservations r
  join public.order_items i on i.id = r.order_item_id
  join lateral public.order_item_variants(i.order_id) v on v.item_id = i.id
  where r.status = 'active'
    and (r.variant_id is distinct from v.variant_id or r.quantity > i.quantity)
$$, 'STK-06 an active order hold is for its line''s item and at most its quantity');

select * from finish();
rollback;
