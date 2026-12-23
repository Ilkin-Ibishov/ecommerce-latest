-- #617: the store's switch for delivery hours and the lead time before a window may start.
-- Ids use the prefix 00000000-0000-4000-8000-0000006170. Every row is rolled back. Times are set relative to now(),
-- which is fixed for the transaction, so the result does not depend on the hour the test runs.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000617a01', 's617-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000617a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000617b00', 'pgtap-617', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000617b01', '00000000-0000-4000-8000-000000617b00', 'S617-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000617b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000617b01', 100, 'manual_adjustment');
select public.add_delivery_preset();

create function pg_temp.m(p_name text) returns uuid language sql as $$
  select id from public.delivery_methods where name = p_name and store_id = public.default_store_id() $$;
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000617c' || p_id)::uuid $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date $$;
create function pg_temp.setting(p_key text, p_value text) returns void language sql as $$
  insert into public.store_settings (key, value) values (p_key, p_value)
  on conflict (store_id, key) do update set value = excluded.value $$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000617b00',
    'variant_id', '00000000-0000-4000-8000-000000617b01', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'S617', 'line_total', 10)) $$;
create function pg_temp.place(p_id text, p_method text, p_city text, p_fee numeric, p_schedule jsonb) returns uuid language sql as $$
  select public.place_manual_order_with_delivery(pg_temp.o(p_id), '00000000-0000-4000-8000-000000617a01', 'phone', 'Buyer 617',
    '+994500000617', 'Nizami 1', 10, pg_temp.items(), p_city, pg_temp.m(p_method), null, null, p_fee, null, p_schedule) $$;
create function pg_temp.on_day(p_day date, p_slot uuid default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('choice', 'date', 'date', p_day, 'slot_id', p_slot)) $$;
-- Is the slot listed for the method on the day?
create function pg_temp.listed(p_method text, p_day date, p_slot uuid) returns boolean language sql as $$
  select exists (select 1 from public.delivery_day_options(pg_temp.m(p_method)) d, jsonb_array_elements(d.slots) e
                 where d.day = p_day and e->>'id' = p_slot::text) $$;
-- One hour from now in Baku, to the minute: the start of the "soon" pickup window and its day.
create function pg_temp.soon() returns timestamp language sql as $$
  select date_trunc('minute', now() at time zone 'Asia/Baku' + interval '60 minutes') $$;

-- The two settings.
select is(public.delivery_slots_enabled(public.default_store_id()), false, '#617 the switch is off when unset');
select is(public.delivery_slot_lead_minutes(public.default_store_id()), 120, '#617 the lead time is 120 minutes when unset');
select pg_temp.setting('delivery_slots_enabled', 'yes');
select is(public.delivery_slots_enabled(public.default_store_id()), false, '#617 only "true" switches it on');
select pg_temp.setting('delivery_slot_lead_minutes', '45');
select is(public.delivery_slot_lead_minutes(public.default_store_id()), 45, '#617 the store''s lead time');
select pg_temp.setting('delivery_slot_lead_minutes', '721');
select is(public.delivery_slot_lead_minutes(public.default_store_id()), 120, '#617 more than 12 hours counts as unset');
select pg_temp.setting('delivery_slot_lead_minutes', '2h');
select is(public.delivery_slot_lead_minutes(public.default_store_id()), 120, '#617 an unreadable lead time counts as unset');
select ok(not has_function_privilege('store_api', 'public.delivery_slots_enabled(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.delivery_slot_lead_minutes(uuid)', 'EXECUTE'), '#617 only the placement functions read them');

-- Every day works and the cutoff is late, so the base day is today for every hour of the test.
select pg_temp.setting('delivery_working_days', '1,2,3,4,5,6,7');
select pg_temp.setting('delivery_cutoff_time', '23:59');
select pg_temp.setting('delivery_slot_lead_minutes', '0');
insert into public.delivery_slots (id, is_pickup, start_time, end_time, capacity)
values ('00000000-0000-4000-8000-000000617d01', false, '10:00', '14:00', 1);

-- Off: the store works as without slots.
select pg_temp.setting('delivery_slots_enabled', 'false');
select ok((select bool_and(slots is null) from public.delivery_day_options(pg_temp.m('Bakı daxili'))), '#617 off: no hours are listed');
select lives_ok($$select pg_temp.place('01', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 2))$$, '#617 off: a day needs no hours');
select lives_ok($$select pg_temp.place('02', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 2, '00000000-0000-4000-8000-000000617d01'))$$, '#617 off: a sent slot is not refused');
select is((select row(delivery_slot_id, delivery_slot_start, promised_from)::text from public.orders where id = pg_temp.o('02')),
  row(null::uuid, null::time, pg_temp.today() + 2)::text, '#617 off: it is ignored and takes no place');

-- On: the hours of that kind are required; a kind without slots keeps day-only answers.
select pg_temp.setting('delivery_slots_enabled', 'true');
select ok(pg_temp.listed('Bakı daxili', pg_temp.today() + 2, '00000000-0000-4000-8000-000000617d01'), '#617 on: the hours are listed');
select throws_ok($$select pg_temp.place('03', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 2))$$, 'OR021', null, '#617 on: the hours are required');
select ok((select bool_and(slots is null) from public.delivery_day_options(pg_temp.m('Mağazadan götürmə'))), '#617 on: pickup without slots lists no hours');
select lives_ok($$select pg_temp.place('04', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.today() + 1))$$, '#617 on: pickup without slots needs no hours');
select lives_ok($$select pg_temp.place('05', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 3, '00000000-0000-4000-8000-000000617d01'))$$, '#617 on: the last place is taken');
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 3, '00000000-0000-4000-8000-000000617d01'))$$, 'OR022', null, '#617 on: the next order finds it full');
update public.delivery_slots set start_time = '11:00', end_time = '15:00' where id = '00000000-0000-4000-8000-000000617d01';
select is((select row(delivery_slot_start, delivery_slot_end)::text from public.orders where id = pg_temp.o('05')),
  '(10:00:00,14:00:00)', '#617 editing the window does not change an order placed in it');

-- The lead time: a pickup window that starts in one hour.
insert into public.delivery_slots (id, is_pickup, start_time, end_time)
values ('00000000-0000-4000-8000-000000617d02', true, pg_temp.soon()::time, '23:59:59');
select pg_temp.setting('delivery_slot_lead_minutes', '120');
select ok(not pg_temp.listed('Mağazadan götürmə', pg_temp.soon()::date, '00000000-0000-4000-8000-000000617d02'), '#617 a window starting within the lead time is not listed');
select throws_ok($$select pg_temp.place('07', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.soon()::date, '00000000-0000-4000-8000-000000617d02'))$$, 'OR021', null, '#617 and is refused');
select pg_temp.setting('delivery_slot_lead_minutes', '30');
select ok(pg_temp.listed('Mağazadan götürmə', pg_temp.soon()::date, '00000000-0000-4000-8000-000000617d02'), '#617 with a shorter lead time it is listed');
select lives_ok($$select pg_temp.place('07', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.soon()::date, '00000000-0000-4000-8000-000000617d02'))$$, '#617 and accepted');

select * from finish();
rollback;
