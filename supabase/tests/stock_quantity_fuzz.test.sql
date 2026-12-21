-- Randomized stock sequences on 3 variants, with negative stock off and on: receipts and their cancels, till sales
-- (also with "there are N", AC 11), parked sales and their approval, voids, adjustments, holds and pick-ups, and S4
-- online orders (rules §3, AC 26): an order reserves (on hand unchanged), courier assignment takes the stock out, a
-- cancel releases before assignment and puts the units with the courier after it, and the shop receives them back or
-- marks them not returned. A model of on hand and of what is held is kept beside the database and checked after every
-- step: on hand, available (on hand - held), on hand >= 0 with the flag off, no order step leaving available below 0
-- (a till sale may take reserved units, AC 13), and verify_stock_integrity. Seeds are fixed, so a failure names its
-- seed and step. A receipt cancel follows the Cin7 rule (rules §3, S3), so the model logs the outs, and keeps the
-- units active holds need (S4 audit finding 8). Every row is
-- rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f001', 'fz-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000000f002', 'fz-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000000f001';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-00000000f002';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000000f100', 'fz-product', 20);
create temp table fz_model (variant_id uuid primary key, qty numeric);
create temp table fz_doc (id uuid primary key, kind text, variant_id uuid, qty int, status text);
create temp table fz_rstep (id uuid primary key, step int);
create temp table fz_before (variant_id uuid primary key, qty numeric);
create temp table fz_out (variant_id uuid, step int, doc_id uuid);

create function pg_temp.vid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000f1' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.rnd(lo int, hi int) returns int language sql as $$
  select lo + floor(random() * (hi - lo + 1))::int $$;
-- Active holds and reserved (placed, not yet assigned) orders.
create function pg_temp.held(v uuid) returns numeric language sql as $$
  select coalesce(sum(qty), 0) from fz_doc where variant_id = v
    and ((kind = 'hold' and status = 'active') or (kind = 'order' and status = 'placed')) $$;
create function pg_temp.avail(v uuid) returns numeric language sql as $$
  select pv.on_hand - coalesce((select sum(r.quantity) from public.reservations r where r.variant_id = v
    and r.status = 'active'), 0) from public.product_variants pv where pv.id = v $$;
-- verify_stock_integrity reads one store (S4 AC 25): the default store's claims, then the caller's back.
create function pg_temp.integrity_rows() returns integer language plpgsql as $$
declare v_old text := current_setting('request.jwt.claims', true); v_n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select count(*)::int into v_n from public.verify_stock_integrity() i where i.variant_id in (select variant_id from fz_model);
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  return v_n;
end $$;
-- The owner rings the sales up: receipts here cost up to 40 against a price of 20, and since S6 a seller's sale below
-- cost waits for the owner's approval (rules §5); that rule has its own tests in s6_till_payments.test.sql.
create function pg_temp.sale(p_id uuid, p_v uuid, p_q int, p_counted int) returns void language sql as $$
  select null::void from public.post_counter_sale(jsonb_build_object('id', p_id, 'sold_at', now(), 'payment_method',
    'cash', 'note', null, 'displayed_total', p_q * 20, 'bundle_discount', 0, 'owner_discount', 0,
    'total_amount', p_q * 20, 'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', p_v,
    'quantity', p_q, 'charged_unit_price', 20, 'bundle_id', null, 'net_line_total', p_q * 20)
    || case when p_counted is null then '{}'::jsonb else jsonb_build_object('counted_quantity', p_counted) end)),
    'h-' || p_id, '00000000-0000-4000-8000-00000000f001') $$;

-- One run; returns the broken invariants. The run's rows are undone by the final raise.
create function pg_temp.fuzz(p_seed int, p_steps int, p_neg boolean) returns setof text language plpgsql as $fz$
declare
  v_owner constant uuid := '00000000-0000-4000-8000-00000000f001';
  v_prod constant uuid := '00000000-0000-4000-8000-00000000f100';
  v_out text[] := '{}'; v_step int; v_op text; v_v uuid; v_q int; v_mq numeric; v_id uuid; v_line uuid; v_k int;
  v_n int; v_ok boolean; v_status text; v_x record; v_ops text[] := '{}'; v_rstep int; v_doc uuid;
begin
  perform setseed(((p_seed % 1999) - 999) / 1000.0);
  begin
    delete from fz_model; delete from fz_doc; delete from fz_rstep; delete from fz_out;
    update public.site_settings set allow_negative_stock = p_neg where store_id = public.default_store_id();
    for v_n in 1..3 loop
      insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
      values (pg_temp.vid(v_n), v_prod, 'FZ-' || v_n, 20, v_n = 1, true);
      perform public.set_opening_cost(pg_temp.vid(v_n), 5);
      insert into fz_model values (pg_temp.vid(v_n), 0);
    end loop;
    for v_step in 1..p_steps loop
      v_op := (array['receive','receive','sell','sell','approve','void','reverse','adjust','order','order','assign',
        'assign','cancel','hold','pickup','courier_receive','courier_receive','not_returned','till_correct'])[pg_temp.rnd(1, 19)];
      v_v := pg_temp.vid(pg_temp.rnd(1, 3)); v_q := pg_temp.rnd(1, 6);
      select qty into v_mq from fz_model where variant_id = v_v;
      v_id := gen_random_uuid(); v_rstep := null; v_doc := null; v_status := null;
      delete from fz_before; insert into fz_before select * from fz_model;
      begin
        if v_op = 'receive' then
          v_q := pg_temp.rnd(1, 10);
          insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
          values (v_id, 'FZ-' || left(v_id::text, 8), 'draft', v_owner, now());
          insert into public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order)
          values (v_id, v_v, v_q, 1) returning id into v_line;
          insert into public.goods_receipt_line_costs (line_id, unit_cost) values (v_line, pg_temp.rnd(1, 40));
          perform public.post_goods_receipt(v_id, v_owner);
          insert into fz_doc values (v_id, 'receipt', v_v, v_q, 'posted');
          insert into fz_rstep values (v_id, v_step);
          update fz_model set qty = qty + v_q where variant_id = v_v;
        elsif v_op in ('sell', 'till_correct') then
          -- "there are N": allowed only above on hand, at most the cart, and with nothing reserved (ST077, ST078)
          v_n := case when v_op = 'sell' then null when v_mq < v_q then pg_temp.rnd(greatest(v_mq::int + 1, 0), v_q)
                 else v_q end;
          v_ok := v_op = 'sell' or (pg_temp.held(v_v) = 0 and v_n > v_mq and v_n <= v_q);
          begin
            perform pg_temp.sale(v_id, v_v, v_q, v_n);
            select status into v_status from public.counter_sales where id = v_id;
            insert into fz_doc values (v_id, 'sale', v_v, v_q, v_status);
            v_doc := v_id;
            if v_status = 'posted' then update fz_model set qty = coalesce(v_n, qty) - v_q where variant_id = v_v; end if;
            if not v_ok or (v_status = 'posted') <> (p_neg or coalesce(v_n, v_mq) >= v_q) then
              v_out := v_out || format('step %s: %s of %s (N %s) with %s on hand became %s', v_step, v_op, v_q, v_n,
                v_mq, v_status);
            end if;
            if v_status <> 'posted' and exists (select 1 from public.stock_movements where transaction_id = v_id) then
              v_out := v_out || format('step %s: a parked sale left stock movements', v_step);
            end if;
          exception when others then
            if v_ok then v_out := v_out || format('step %s: %s refused (%s %s)', v_step, v_op, sqlstate, sqlerrm); end if;
          end;
        elsif v_op in ('approve', 'void', 'reverse', 'cancel', 'pickup', 'assign', 'courier_receive', 'not_returned') then
          select * into v_x from fz_doc where kind = case v_op when 'reverse' then 'receipt' when 'cancel' then 'order'
              when 'assign' then 'order' when 'pickup' then 'hold' when 'courier_receive' then 'courier'
              when 'not_returned' then 'courier' else 'sale' end
            and status = any(case v_op when 'pickup' then '{active}' when 'approve' then '{needs_owner}'
              when 'void' then '{posted,needs_owner}' when 'cancel' then '{placed,assigned}' when 'assign' then '{placed}'
              when 'reverse' then '{posted}' else '{out}' end::text[])
          order by random() limit 1;
          if not found then continue; end if;
          select qty into v_mq from fz_model where variant_id = v_x.variant_id;
          v_rstep := (select step from fz_rstep where id = v_x.id);
          v_doc := v_x.id;
          v_k := case v_op when 'courier_receive' then pg_temp.rnd(1, v_x.qty + 1) else pg_temp.rnd(1, v_x.qty) end;
          v_ok := case v_op when 'cancel' then true when 'void' then true when 'not_returned' then true
                  when 'courier_receive' then v_k <= v_x.qty when 'assign' then v_mq >= v_x.qty
                  when 'reverse' then v_mq - pg_temp.held(v_x.variant_id) >= v_x.qty and not exists (select 1 from fz_out o
                    where o.variant_id = v_x.variant_id and o.step > v_rstep)
                  else p_neg or v_mq >= v_x.qty end;
          begin
            case v_op
              when 'approve' then perform public.post_pending_counter_sale(v_x.id, v_owner);
              when 'void' then perform public.void_counter_sale(v_x.id, 'fuzz', v_owner);
              when 'reverse' then perform public.reverse_goods_receipt(v_x.id, v_owner, 'fuzz');
              when 'cancel' then perform public.set_order_status(v_x.id, 'cancelled', v_owner);
              when 'assign' then perform public.set_order_status(v_x.id, 'phone_verified', v_owner);
                perform public.set_order_status(v_x.id, 'ready_for_dispatch', v_owner);
              when 'courier_receive' then perform public.receive_courier_units(v_x.id, v_k, v_owner);
              when 'not_returned' then perform public.mark_courier_units_not_returned(v_x.id, v_k, v_owner);
              else perform public.fulfil_reservation(v_x.id, v_owner, 0);
            end case;
            if v_op = 'cancel' and v_x.status = 'assigned' then
              insert into fz_doc select oi.id, 'courier', v_x.variant_id, v_x.qty, 'out'
              from public.order_items oi where oi.order_id = v_x.id;
            end if;
            update fz_doc set qty = qty - case when kind = 'courier' then v_k else 0 end,
              status = case v_op when 'approve' then 'posted' when 'assign' then 'assigned'
                when 'courier_receive' then case when qty = v_k then 'done' else 'out' end
                when 'not_returned' then case when qty = v_k then 'done' else 'out' end else 'done' end
            where id = v_x.id;
            if v_op = 'void' then delete from fz_out where doc_id = v_x.id; end if;
            update fz_model set qty = qty + case when v_op = 'void' then v_x.qty when v_op = 'courier_receive' then v_k
              when v_op in ('cancel', 'not_returned') then 0 else -v_x.qty end
            where variant_id = v_x.variant_id and not (v_op = 'void' and v_x.status = 'needs_owner');
            if not v_ok then
              v_out := v_out || format('step %s: %s of %s/%s allowed with %s on hand', v_step, v_op, v_x.qty, v_k, v_mq);
            end if;
          exception when others then
            if v_ok then
              v_out := v_out || format('step %s: %s of %s/%s refused (%s %s) with %s on hand', v_step, v_op, v_x.qty,
                v_k, sqlstate, sqlerrm, v_mq);
            end if;
          end;
        elsif v_op = 'adjust' then
          v_n := greatest(0, pg_temp.rnd(-2, greatest(v_mq, 0)::int + 3));
          perform public.set_variant_stock_safe(v_v, v_n, v_owner, case when v_n >= v_mq then 'stocktake_correction'
            else (array['damage_write_off', 'stocktake_correction', 'manual_adjustment'])[pg_temp.rnd(1, 3)] end, 'fuzz');
          update fz_model set qty = v_n where variant_id = v_v;
        elsif v_op in ('order', 'hold') then
          v_ok := v_mq - pg_temp.held(v_v) >= v_q;  -- whatever the flag (AC 2)
          begin
            if v_op = 'order' then
              -- #440 caps pending orders at 3 per user; give each fuzzed order its own buyer row.
              insert into auth.users (id, email)
              values (v_id, 'fz-buyer-' || v_id::text || '@example.invalid');
              perform public.place_order(v_id, v_id, 'FZ', '000', 'x', v_q * 20, 0, v_q * 20,
                jsonb_build_array(jsonb_build_object('product_id', v_prod, 'variant_id', v_v, 'quantity', v_q,
                  'product_price_snapshot', 20, 'product_title_snapshot', 'FZ', 'variant_title_snapshot', null,
                  'sku_snapshot', null, 'line_total', v_q * 20)), null, 0, null);
            else
              v_id := (public.create_reservation(v_v, v_q, 'FZ', '000', v_q * 20, v_q * 20, 'deposit', null, null,
                v_owner, null)->>'id')::uuid;
            end if;
            insert into fz_doc values (v_id, v_op, v_v, v_q, case v_op when 'order' then 'placed' else 'active' end);
            if not v_ok then v_out := v_out || format('step %s: %s of %s made with %s on hand', v_step, v_op, v_q, v_mq); end if;
          exception when others then
            if v_ok then v_out := v_out || format('step %s: %s of %s refused (%s %s)', v_step, v_op, v_q, sqlstate, sqlerrm); end if;
          end;
        end if;
        v_ops := v_ops || v_op;
        -- log each fall of the model's on hand as an out, except a receipt cancel; a posted till sale is an out even
        -- when its correction lifted on hand first; a sale keeps its id for a void
        insert into fz_out select m.variant_id, v_step, case when v_op in ('sell', 'approve', 'till_correct') then v_doc end
        from fz_model m join fz_before b using (variant_id)
        where v_op <> 'reverse' and (m.qty < b.qty or (v_op = 'till_correct' and v_status = 'posted' and m.variant_id = v_v));
      exception when others then
        v_out := v_out || format('step %s: %s raised %s %s', v_step, v_op, sqlstate, sqlerrm);
      end;
      -- invariants after every step
      for v_x in select m.variant_id, m.qty, pv.on_hand, pg_temp.avail(m.variant_id) as avail,
                 m.qty - pg_temp.held(m.variant_id) as model_avail
                 from fz_model m join public.product_variants pv on pv.id = m.variant_id loop
        if v_x.on_hand <> v_x.qty or v_x.avail <> v_x.model_avail then
          v_out := v_out || format('step %s: on hand %s, model %s; available %s, model %s', v_step, v_x.on_hand, v_x.qty,
            v_x.avail, v_x.model_avail);
          update fz_model set qty = v_x.on_hand where variant_id = v_x.variant_id;
        end if;
        if not p_neg and v_x.on_hand < 0 then
          v_out := v_out || format('step %s: on hand %s with negative stock off', v_step, v_x.on_hand);
        end if;
        if v_op = 'order' and v_ok and v_x.variant_id = v_v and v_x.avail < 0 then
          v_out := v_out || format('step %s: an order left available at %s', v_step, v_x.avail);
        end if;
      end loop;
      if pg_temp.integrity_rows() > 0 then
        v_out := v_out || format('step %s: verify_stock_integrity reports a problem', v_step);
      end if;
      exit when array_length(v_out, 1) >= 3;
    end loop;
    raise exception 'fz_rollback';
  exception when others then
    if sqlerrm <> 'fz_rollback' then v_out := v_out || format('run stopped: %s %s', sqlstate, sqlerrm); end if;
  end;
  return query select format('seed %s, negative stock %s: %s', p_seed, case when p_neg then 'on' else 'off' end, o) from unnest(v_out) o
    union all select distinct 'ran ' || o from unnest(v_ops) o;
end $fz$;

create temp table fz_result as
  select f from generate_series(1, 30) s, pg_temp.fuzz(s, 60, false) f
  union all select f from generate_series(101, 130) s, pg_temp.fuzz(s, 60, true) f;

select is(array(select f from fz_result where f like 'seed %, negative stock off:%'), '{}'::text[],
  '30 random sequences with negative stock off keep on hand and available equal to the model, on hand never below 0');
select is(array(select f from fz_result where f like 'seed %, negative stock on:%'), '{}'::text[],
  '30 random sequences with negative stock on keep on hand and available equal to the model');
select is((select count(distinct f)::int from fz_result where f like 'ran %'), 14,
  'every kind of step ran at least once');

select * from finish();
rollback;
