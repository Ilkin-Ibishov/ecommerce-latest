-- Data invariants (#812), money (rules §5, §6, §11): see stock_invariants.test.sql for how these files run.
-- Orders with no lines exist only as test fixtures (place_order refuses an empty cart), so MON-01 skips them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- ── Money (rules §5, §6) ──────────────────────────────────────────────────────────────────────────────────────────
select is_empty($$
  select o.id, o.subtotal_azn, sum(i.line_total) as lines
  from public.orders o join public.order_items i on i.order_id = o.id
  group by o.id
  having o.subtotal_azn <> sum(i.line_total) or bool_or(i.line_total <> round(i.product_price_snapshot * i.quantity, 2))
$$, 'MON-01 an order''s lines are price times quantity and add up to its subtotal');

select is_empty($$
  select s.id, s.total_amount, sum(l.net_line_total) as net_lines,
    sum(l.quantity * l.charged_unit_price - l.line_discount) - s.bundle_discount - s.owner_discount as priced
  from public.counter_sales s join public.counter_sale_lines l on l.sale_id = s.id
  group by s.id
  having s.total_amount <> sum(l.net_line_total)
      or s.total_amount <> sum(l.quantity * l.charged_unit_price - l.line_discount) - s.bundle_discount - s.owner_discount
      or bool_or(l.net_line_total > l.quantity * l.charged_unit_price - l.line_discount)
$$, 'MON-02 a till sale''s net lines add up to its total, and prices less every discount give the same total');

-- Kept alongside the ST027 deferred triggers: trg_counter_sales_has_payments watches INSERT and UPDATE OF
-- total_amount (not deposit_amount), and this also catches rows written while triggers were disabled.
select is_empty($$
  select s.id, s.total_amount, s.deposit_amount, coalesce(sum(p.amount), 0) as paid
  from public.counter_sales s left join public.counter_sale_payments p on p.sale_id = s.id
  group by s.id having s.total_amount <> coalesce(sum(p.amount), 0) + s.deposit_amount
$$, 'MON-03 a till sale''s payments and its hold''s deposit add up to its total');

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
  with x as (
    select h.id, h.status, h.source, h.order_method, h.refund_total, h.fee_refund,
      (select count(*) from public.customer_return_lines r where r.return_id = h.id) as line_count,
      (select coalesce(sum(r.refund_amount), 0) from public.customer_return_lines r where r.return_id = h.id) as lines,
      (select coalesce(sum(f.amount), 0) from public.customer_return_refunds f where f.return_id = h.id) as refunded
    from public.customer_returns h)
  select * from x
  where (x.line_count > 0 and x.refund_total <> x.lines + x.fee_refund)
     or (x.line_count = 0 and (x.source <> 'order' or x.order_method is distinct from 'card_to_card' or x.fee_refund <> 0))
     or (x.status = 'posted' and x.refund_total <> x.refunded)
$$, 'MON-05 a return refunds its lines plus the fee (a transfer back with no goods only by card to card), and a posted return pays out exactly that');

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

-- store_id equality is held by FK cash_closes_prev_close_id_fkey (ACC-01).
select is_empty($$
  select c.id, c.opening_amount, p.kept_amount
  from public.cash_closes c join public.cash_closes p on p.id = c.prev_close_id
  where c.opening_amount <> p.kept_amount
$$, 'MON-07 each close opens with what the previous close in its store kept in the box');

-- store_id equality is held by FKs cash_movements_reverses_id_fkey and counter_debt_entries_reverses_entry_id_fkey (ACC-01).
select is_empty($$
  select 'cash' as kind, r.id, r.reverses_id as reversed
  from public.cash_movements r left join public.cash_movements o on o.id = r.reverses_id
  where r.kind = 'reversal'
    and (o.id is null or o.kind = 'reversal' or o.amount <> r.amount)
  union all
  select 'debt', r.id, r.reverses_entry_id
  from public.counter_debt_entries r left join public.counter_debt_entries o on o.id = r.reverses_entry_id
  where r.kind = 'reversal'
    and (o.id is null or o.kind = 'reversal' or o.amount <> r.amount or o.customer_id <> r.customer_id)
$$, 'MON-08 a reversal undoes an ordinary entry of its own store (and customer) for the same amount');

-- counter_customer_debts reads only the request's store, so the balance is summed here the same way.
select is_empty($$
  select s.id as customer_id, null::numeric as owed, null::numeric as paid
  from public.counter_sales s join public.counter_sale_payments p on p.sale_id = s.id and p.method = 'debt'
  where s.customer_id is null and p.amount > 0
  union all
  (with debt as (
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
  where coalesce(p.paid, 0) > coalesce(d.owed, 0))
$$, 'MON-09 a debt sale names its customer, and repayments, write-offs and returns never take a debt below 0');

-- o.store_id = h.store_id is held by FK courier_handover_orders_handover_id_fkey (ACC-01).
select is_empty($$
  select h.id, h.status, h.expected_cash, h.card_amount,
    coalesce(sum(o.cash_expected) filter (where o.active), 0) as orders_cash,
    coalesce(sum(o.card_amount) filter (where o.active), 0) as orders_card
  from public.courier_handovers h left join public.courier_handover_orders o on o.handover_id = h.id
  where h.status <> 'reopened'
  group by h.id
  having h.expected_cash <> coalesce(sum(o.cash_expected) filter (where o.active), 0)
      or h.card_amount <> coalesce(sum(o.card_amount) filter (where o.active), 0)
$$, 'MON-10 a courier hand-over expects the cash and card of its own orders');

select is_empty($$
  select r.sale_id::text, f.method, sum(f.amount) as refunded, coalesce(p.amount, 0) as paid
  from public.customer_return_refunds f
  join public.customer_returns r on r.id = f.return_id and r.status = 'posted' and r.source = 'counter_sale'
  left join public.counter_sale_payments p on p.sale_id = r.sale_id and p.method = f.method
  where f.method <> 'cash'
  group by r.sale_id, f.method, p.amount having sum(f.amount) > coalesce(p.amount, 0)
  union all
  select r.sale_id::text, 'all', sum(r.refund_total), s.total_amount
  from public.customer_returns r join public.counter_sales s on s.id = r.sale_id
  where r.status = 'posted'
  group by r.sale_id, s.total_amount having sum(r.refund_total) > s.total_amount
$$, 'MON-11 a till refund goes back no more than the customer paid that way, and returns never refund more than the sale');

select is_empty($$
  with refunds as (
    select f.return_id, f.amount
    from public.customer_return_refunds f
    where f.method = 'debt'
  ), entries as (
    select e.return_id, sum(e.amount) as amount
    from public.counter_debt_entries e
    where e.kind = 'return'
    group by e.return_id
  )
  select coalesce(f.return_id, e.return_id) as return_id,
    coalesce(f.amount, 0) as refunded,
    coalesce(e.amount, 0) as entries
  from refunds f full join entries e on e.return_id = f.return_id
  where f.return_id is null or e.return_id is null or f.amount <> e.amount
$$, 'MON-12 a debt refund and the return''s debt entries match on both sides');

select is_empty($$
  select 'till' as kind, p.sale_id::text as id, p.line_no, l.charged_unit_price as price, sum(p.price_share) as parts
  from public.sale_line_parts p join public.counter_sale_lines l on l.sale_id = p.sale_id and l.line_no = p.line_no
  group by p.sale_id, p.line_no, l.charged_unit_price having sum(p.price_share) <> l.charged_unit_price
  union all
  select 'order', i.id::text, null, i.product_price_snapshot, sum(p.price_share)
  from public.sale_line_parts p join public.order_items i on i.id = p.order_item_id
  group by i.id, i.product_price_snapshot having sum(p.price_share) <> i.product_price_snapshot
$$, 'MON-13 a gift box''s parts share exactly its unit price (rules §11)');

-- Delivered orders may be returned before courier hand-over and refunded by cash or card_to_card regardless of how
-- they were paid, so the settled-payments bound checks only settled orders with no door-refused units (where
-- courier_order_due subtracts full line_total rather than coupon-discounted paid_total).
select is_empty($$
  with r as (
    select cr.order_id,
      coalesce(sum(cr.refund_total), 0) as total_refunded,
      coalesce(sum(cr.refund_total) filter (
        where not exists (select 1 from public.customer_return_lines rl where rl.return_id = cr.id)), 0) as noline_refunded,
      coalesce(sum(cr.refund_total) filter (
        where exists (select 1 from public.customer_return_lines rl where rl.return_id = cr.id)), 0) as goods_refunded,
      bool_or(not exists (select 1 from public.customer_return_lines rl where rl.return_id = cr.id)) as has_noline
    from public.customer_returns cr
    where cr.source = 'order' and cr.status = 'posted'
    group by cr.order_id
  ), paid as (
    select r.order_id,
      coalesce((select sum(t.amount) from public.order_transfers t
                where t.order_id = r.order_id and t.voided_at is null), 0) as transfers,
      coalesce((select sum(ho.cash_expected + ho.card_amount) from public.courier_handover_orders ho
                join public.courier_handovers h on h.id = ho.handover_id
                where ho.order_id = r.order_id and ho.active and h.status <> 'reopened'), 0) as courier,
      coalesce((select sum(pp.amount) from public.pickup_payments pp
                where pp.order_id = r.order_id), 0) as pickup,
      exists (select 1 from public.courier_handover_orders ho
              join public.courier_handovers h on h.id = ho.handover_id
              where ho.order_id = r.order_id and ho.active and h.status <> 'reopened')
        or exists (select 1 from public.pickup_payments pp where pp.order_id = r.order_id) as settled
    from r
  )
  select o.id as order_id, o.status, o.total_azn, r.total_refunded, r.noline_refunded, r.goods_refunded,
    p.transfers, p.courier, p.pickup
  from r
  join public.orders o on o.id = r.order_id
  join paid p on p.order_id = r.order_id
  where (o.status in ('cancelled', 'refused_at_delivery') and r.total_refunded > p.transfers)
     or (o.status not in ('cancelled', 'refused_at_delivery') and r.has_noline
         and r.noline_refunded > p.transfers - o.total_azn)
     or (r.goods_refunded > o.total_azn)
     or (p.settled
         and not exists (select 1 from public.order_courier_events e
                         where e.order_id = o.id and e.kind = 'out')
         and r.goods_refunded > p.transfers + p.courier + p.pickup)
$$, 'MON-14 an order refund never exceeds its transfers (no-goods transfer back), its total, or settled payments');

select * from finish();
rollback;
