-- Data invariants (#812): rules on money, stock and access that span rows or tables, so no row trigger holds them.
-- `pnpm db:invariants` runs this file on the database the CI suite leaves behind (integration, serial and E2E
-- tests), after verify_stock_integrity (ledger vs on hand, average-cost projection, movements with no cost row,
-- order holds past their status, courier units), which this file does not repeat. Each query lists the rows that
-- break its rule, so a failure prints them; rule IDs are what the test bank links. Row rules (one row's math,
-- append-only tables, the ST001 floor, composite store FKs) are in the schema; catalog rules in supabase/tests
-- (tenant_isolation_catalog, tenant_fk_has_store_id). Read-only, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- ── Stock (rules §3) ──────────────────────────────────────────────────────────────────────────────────────────────
select is_empty($$
  select v.id, v.on_hand, p.kind
  from public.product_variants v join public.products p on p.id = v.product_id
  where v.on_hand < 0
    and (p.kind = 'bundle' or not exists (
      select 1 from public.stock_movements m where m.variant_id = v.id and m.negative_stock_override))
$$, 'STK-01 on hand is below 0 only after a movement the store''s negative-stock setting let through, never for a gift box');

select is_empty($$
  select m.id, count(c.movement_id) as cost_rows
  from public.stock_movements m left join public.stock_movement_costs c on c.movement_id = m.id
  group by m.id
  having count(c.movement_id) > 1
      or bool_or(c.variant_id <> m.variant_id or c.store_id <> m.store_id or c.quantity_delta <> m.quantity_delta)
$$, 'STK-02 a movement has at most one cost row, with its own item, store and quantity');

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
    when 'goods_receipt' then exists (select 1 from public.goods_receipts d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'goods_receipt_line' then exists (select 1 from public.goods_receipt_lines d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'stocktake' then exists (select 1 from public.stocktakes d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'customer_return' then exists (select 1 from public.customer_returns d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'reservation' then exists (select 1 from public.reservations d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_batch' then exists (select 1 from public.assembly_batches d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_confirm' then exists (select 1 from public.assembly_confirms d where d.id::text = m.reference_id and d.store_id = m.store_id)
    when 'assembly_break' then exists (select 1 from public.assembly_breaks d where d.id::text = m.reference_id and d.store_id = m.store_id)
    else false end
$$, 'STK-04 a movement that names its document points at a document of a known kind in its own store');

select is_empty($$
  select l.sale_id, l.line_no, l.quantity as sold, sum(r.quantity) as returned
  from public.customer_return_lines r
  join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
  join public.counter_sale_lines l on l.sale_id = h.sale_id and l.line_no = r.line_no and l.variant_id = r.variant_id
  group by l.sale_id, l.line_no, l.quantity having sum(r.quantity) > l.quantity
  union all
  select i.order_id, null, i.quantity, sum(r.quantity)
  from public.customer_return_lines r
  join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
  join public.order_items i on i.id = r.order_item_id and i.variant_id = r.variant_id
  group by i.id, i.order_id, i.quantity having sum(r.quantity) > i.quantity
$$, 'STK-05 returns never take back more units than the sale line sold');

select is_empty($$
  select r.id, r.variant_id, i.variant_id as line_variant, r.quantity, i.quantity as line_quantity
  from public.reservations r
  join public.order_items i on i.id = r.order_item_id
  where r.status = 'active'
    and (r.variant_id is distinct from i.variant_id or r.quantity > i.quantity)
$$, 'STK-06 an active order hold is for its line''s item and at most its quantity');

-- ── Money (rules §5, §6) ──────────────────────────────────────────────────────────────────────────────────────────
select is_empty($$
  select o.id, o.subtotal_azn, coalesce(sum(i.line_total), 0) as lines, o.discount_azn, o.delivery_fee_azn, o.total_azn
  from public.orders o left join public.order_items i on i.order_id = o.id
  group by o.id
  having o.subtotal_azn <> coalesce(sum(i.line_total), 0)
      or bool_or(i.line_total <> round(i.product_price_snapshot * i.quantity, 2))
      or o.total_azn <> o.subtotal_azn - o.discount_azn + coalesce(o.delivery_fee_azn, 0)
$$, 'MON-01 an order''s lines are price times quantity, add up to its subtotal, and subtotal less discount plus fee is its total');

select is_empty($$
  select s.id, s.total_amount, sum(l.net_line_total) as net_lines,
    sum(l.quantity * l.charged_unit_price - l.line_discount) - s.bundle_discount - s.owner_discount as priced
  from public.counter_sales s join public.counter_sale_lines l on l.sale_id = s.id
  group by s.id
  having s.total_amount <> sum(l.net_line_total)
      or s.total_amount <> sum(l.quantity * l.charged_unit_price - l.line_discount) - s.bundle_discount - s.owner_discount
      or bool_or(l.net_line_total > l.quantity * l.charged_unit_price - l.line_discount)
$$, 'MON-02 a till sale''s net lines add up to its total, and prices less every discount give the same total');

select is_empty($$
  select s.id, s.total_amount, coalesce(sum(p.amount), 0) as paid
  from public.counter_sales s left join public.counter_sale_payments p on p.sale_id = s.id
  group by s.id having s.total_amount <> coalesce(sum(p.amount), 0)
$$, 'MON-03 a till sale''s payments add up to its total');

select is_empty($$
  select 'till' as kind, l.sale_id::text as id, l.line_no
  from public.counter_sale_lines l
  where not exists (select 1 from public.counter_sale_line_costs c where c.sale_id = l.sale_id and c.line_no = l.line_no)
  union all
  select 'order', i.id::text, null
  from public.order_items i
  where i.variant_id is not null and not exists (select 1 from public.order_item_costs c where c.item_id = i.id)
$$, 'MON-04 every sale line keeps the cost it was sold at (profit leaves no sale out)');

select is_empty($$
  select h.id, h.status, h.refund_total, h.fee_refund,
    (select coalesce(sum(r.refund_amount), 0) from public.customer_return_lines r where r.return_id = h.id) as lines,
    (select coalesce(sum(f.amount), 0) from public.customer_return_refunds f where f.return_id = h.id) as refunded
  from public.customer_returns h
  where h.refund_total <> (select coalesce(sum(r.refund_amount), 0) from public.customer_return_lines r where r.return_id = h.id)
                          + h.fee_refund
     or (h.status = 'posted'
         and h.refund_total <> (select coalesce(sum(f.amount), 0) from public.customer_return_refunds f where f.return_id = h.id))
$$, 'MON-05 a return''s refund is its lines plus the fee, and a posted return pays out exactly that');

select is_empty($$
  select l.sale_id::text, l.line_no, l.net_line_total as sold_for, sum(r.refund_amount) as refunded
  from public.customer_return_lines r
  join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
  join public.counter_sale_lines l on l.sale_id = h.sale_id and l.line_no = r.line_no
  group by l.sale_id, l.line_no, l.net_line_total having sum(r.refund_amount) > l.net_line_total
  union all
  select i.id::text, null, i.line_total, sum(r.refund_amount)
  from public.customer_return_lines r
  join public.customer_returns h on h.id = r.return_id and h.status <> 'rejected'
  join public.order_items i on i.id = r.order_item_id
  group by i.id, i.line_total having sum(r.refund_amount) > i.line_total
$$, 'MON-06 returns never refund more than the sale line was sold for');

select is_empty($$
  select c.id, c.opening_amount, p.kept_amount, c.store_id, p.store_id as prev_store
  from public.cash_closes c join public.cash_closes p on p.id = c.prev_close_id
  where c.opening_amount <> p.kept_amount or c.store_id <> p.store_id
  union all
  select null, count(*), null, min(c.store_id::text)::uuid, null
  from public.cash_closes c where c.prev_close_id is not null
  group by c.prev_close_id having count(*) > 1
$$, 'MON-07 each close opens with what the previous close kept in the box, and the chain never forks');

select is_empty($$
  select 'cash' as kind, r.id, r.reverses_id as reversed
  from public.cash_movements r left join public.cash_movements o on o.id = r.reverses_id
  where r.kind = 'reversal'
    and (o.id is null or o.kind = 'reversal' or o.amount <> r.amount or o.store_id <> r.store_id
         or (select count(*) from public.cash_movements x where x.reverses_id = r.reverses_id) > 1)
  union all
  select 'debt', r.id, r.reverses_entry_id
  from public.counter_debt_entries r left join public.counter_debt_entries o on o.id = r.reverses_entry_id
  where r.kind = 'reversal'
    and (o.id is null or o.kind = 'reversal' or o.amount <> r.amount or o.store_id <> r.store_id
         or o.customer_id <> r.customer_id
         or (select count(*) from public.counter_debt_entries x where x.reverses_entry_id = r.reverses_entry_id) > 1)
$$, 'MON-08 a reversal undoes one ordinary entry of its own store (and customer) for the same amount, once');

select is_empty($$
  with debt as (
    select s.store_id, s.customer_id, sum(p.amount) as owed
    from public.counter_sales s join public.counter_sale_payments p on p.sale_id = s.id and p.method = 'debt'
    where s.status = 'posted' and s.customer_id is not null
    group by s.store_id, s.customer_id
  ), paid as (
    select e.store_id, e.customer_id, sum(case when e.kind = 'reversal' then -e.amount else e.amount end) as paid
    from public.counter_debt_entries e group by e.store_id, e.customer_id
  )
  select coalesce(d.customer_id, p.customer_id) as customer_id, coalesce(d.owed, 0) as owed, p.paid
  from debt d full join paid p on p.store_id = d.store_id and p.customer_id = d.customer_id
  where coalesce(p.paid, 0) > coalesce(d.owed, 0)
$$, 'MON-09 repayments, write-offs and returns never take a till customer''s debt below 0');

select is_empty($$
  select h.id, h.status, h.expected_cash, h.card_amount,
    coalesce(sum(o.cash_expected) filter (where o.active), 0) as orders_cash,
    coalesce(sum(o.card_amount) filter (where o.active), 0) as orders_card
  from public.courier_handovers h left join public.courier_handover_orders o on o.handover_id = h.id
  where h.status <> 'reopened'
  group by h.id
  having h.expected_cash <> coalesce(sum(o.cash_expected) filter (where o.active), 0)
      or h.card_amount <> coalesce(sum(o.card_amount) filter (where o.active), 0)
  union all
  select null, 'order in two hand-overs', null, null, count(*), null
  from public.courier_handover_orders o where o.active group by o.order_id having count(*) > 1
$$, 'MON-10 a courier hand-over expects the cash and card of its own orders, and an order is settled in one hand-over');

select * from finish();
rollback;
