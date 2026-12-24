-- #506, #508: delivery window, chosen day and slot, pickup without a city, the promised dates and the two views.
-- Ids use the prefix 00000000-0000-4000-8000-0000005080. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000508a01', 's508-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000508a03', 's508-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000508a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000508b00', 'pgtap-508', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000508b01', '00000000-0000-4000-8000-000000508b00', 'S508-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000508b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000508b01', 100, 'manual_adjustment');
select public.add_delivery_preset();

create function pg_temp.m(p_name text) returns uuid language sql as $$
  select id from public.delivery_methods where name = p_name and store_id = public.default_store_id() $$;
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000508c' || p_id)::uuid $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date $$;
create function pg_temp.setting(p_key text, p_value text) returns void language sql as $$
  insert into public.store_settings (key, value) values (p_key, p_value)
  on conflict (store_id, key) do update set value = excluded.value $$;
create function pg_temp.win(p_method text, p_at text) returns text language sql as $$
  select concat_ws(' ', w.earliest, w.promised_from, w.promised_to)
  from public.compute_delivery_window(public.default_store_id(), pg_temp.m(p_method), p_at::timestamptz) w $$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000508b00',
    'variant_id', '00000000-0000-4000-8000-000000508b01', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'S508', 'line_total', 10)) $$;
-- A phone order (no 3-pending cap), so one test can place many.
create function pg_temp.place(p_id text, p_method text, p_city text, p_fee numeric, p_schedule jsonb) returns uuid language sql as $$
  select public.place_manual_order_with_delivery(pg_temp.o(p_id), '00000000-0000-4000-8000-000000508a01', 'phone', 'Buyer 508',
    '+994500000508', 'Nizami 1', 10, pg_temp.items(), p_city, pg_temp.m(p_method), null, null, p_fee, null, p_schedule) $$;
create function pg_temp.on_day(p_day date, p_slot uuid default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('choice', 'date', 'date', p_day, 'slot_id', p_slot)) $$;

-- #506: the window. 18 Dec 2026 is a Friday. "Same day" is a method with 0-1 days.
insert into public.delivery_methods (name, price, eta_min_days, eta_max_days) values ('Same day', 0, 0, 1);
select is(pg_temp.win('Same day', '2026-12-18 14:59+04'), '2026-12-18 2026-12-18 2026-12-19', '#506 defaults: cutoff 15:00, every day works');
select is(pg_temp.win('Same day', '2026-12-18 15:00+04'), '2026-12-19 2026-12-19 2026-12-20', '#506 at the cutoff the next day counts');
select pg_temp.setting('delivery_working_days', '1,2,3,4,5');
select is(pg_temp.win('Same day', '2026-12-18 16:00+04'), '2026-12-21 2026-12-21 2026-12-22', '#506 Friday 16:00, weekend closed: Monday to Tuesday');
select is(pg_temp.win('Same day', '2026-12-18 14:00+04'), '2026-12-18 2026-12-18 2026-12-21', '#506 Friday 14:00: Friday to Monday');
select is(pg_temp.win('Same day', '2026-12-19 10:00+04'), '2026-12-21 2026-12-21 2026-12-22', '#506 a closed day before the cutoff starts on Monday');
select is(pg_temp.win('Same day', '2026-12-19 16:00+04'), '2026-12-21 2026-12-21 2026-12-22', '#506 a closed day after the cutoff also starts on Monday');
insert into public.delivery_closed_days (day, note) values ('2026-12-21', 'Holiday');
select is(pg_temp.win('Same day', '2026-12-18 16:00+04'), '2026-12-22 2026-12-22 2026-12-23', '#506 a closed day is skipped');
select is(pg_temp.win('Rayonlara', '2026-12-18 14:00+04'), '2026-12-23 2026-12-23 2026-12-25', '#506 2-4 working days');
select is(pg_temp.win('Same day', '2026-12-17 20:30+00'), '2026-12-18 2026-12-18 2026-12-22', '#506 00:30 in Baku is the new day (20:30 UTC)');
select is(pg_temp.win('Mağazadan götürmə', '2026-12-18 14:00+04'), '2026-12-18', '#506 a method without days promises nothing, its earliest day is the base day');
select pg_temp.setting('delivery_cutoff_time', '18:00');
select is(pg_temp.win('Same day', '2026-12-18 16:00+04'), '2026-12-18 2026-12-18 2026-12-22', '#506 the store''s own cutoff');
select pg_temp.setting('delivery_cutoff_time', 'noon');
select is(pg_temp.win('Same day', '2026-12-18 16:00+04'), '2026-12-22 2026-12-22 2026-12-23', '#506 an unreadable cutoff counts as 15:00');
delete from public.delivery_closed_days;
select pg_temp.setting('delivery_working_days', '1,2,3,4,5,6,7');

-- The rest runs on today's date: a cutoff of 23:59 keeps today open, 00:00 closes it.
select pg_temp.setting('delivery_cutoff_time', '23:59');

-- #508: as soon as possible, and a caller that does not ask yet.
select lives_ok($$select pg_temp.place('01', 'Bakı daxili', 'Bakı', 5, '{"choice":"asap"}')$$, '#508 as soon as possible');
select is((select row(delivery_time_choice, promised_from, promised_to)::text from public.orders where id = pg_temp.o('01')),
  row('asap', pg_temp.today() + 1, pg_temp.today() + 1)::text, '#508 it keeps the answer and the window');
select lives_ok($$select public.place_manual_order_with_delivery(pg_temp.o('02'), '00000000-0000-4000-8000-000000508a01', 'phone', 'Buyer 508',
  '+994500000508', 'Nizami 1', 10, pg_temp.items(), 'Bakı', pg_temp.m('Bakı daxili'), null, null, 5)$$, '#508 the old call still works');
select is((select row(delivery_time_choice, promised_from)::text from public.orders where id = pg_temp.o('02')),
  row(null::text, pg_temp.today() + 1)::text, '#508 it stores the window and no answer');
update public.delivery_methods set eta_min_days = 5, eta_max_days = 9 where id = pg_temp.m('Bakı daxili');
select pg_temp.setting('delivery_cutoff_time', '00:00');
select is((select promised_from from public.orders where id = pg_temp.o('01')), pg_temp.today() + 1, '#506 a method or settings edit does not move the promise');
update public.delivery_methods set eta_min_days = 1, eta_max_days = 1 where id = pg_temp.m('Bakı daxili');
select pg_temp.setting('delivery_cutoff_time', '23:59');

-- #508: pickup without a city, with a day.
select lives_ok($$select pg_temp.place('03', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.today() + 2))$$, '#508 pickup without a city');
select is((select row(city, is_pickup, delivery_time_choice, promised_from, promised_to)::text from public.orders where id = pg_temp.o('03')),
  row(null::text, true, 'date', pg_temp.today() + 2, pg_temp.today() + 2)::text, '#508 it keeps the day');
select throws_ok($$select pg_temp.place('04', 'Bakı daxili', null, 5, '{"choice":"asap"}')$$, 'DL001', null, '#508 delivery still needs a city');
select throws_ok($$select pg_temp.place('04', 'Mağazadan götürmə', 'Atlantis', 0, '{"choice":"asap"}')$$, 'DL001', null, '#508 a city that is given is checked');

-- #508: the limits of the calendar.
select lives_ok($$select pg_temp.place('05', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 30))$$, '#508 today + 30 is accepted');
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 31))$$, 'OR020', null, '#508 today + 31 is refused');
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today()))$$, 'OR021', null, '#508 before the earliest day is refused');
select throws_ok($$select pg_temp.place('06', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.today() - 1))$$, 'OR021', null, '#508 a past day is refused');
select pg_temp.setting('delivery_cutoff_time', '00:00');
select throws_ok($$select pg_temp.place('06', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.today()))$$, 'OR021', null, '#506 after the cutoff today is refused');
select pg_temp.setting('delivery_cutoff_time', '23:59');
insert into public.delivery_closed_days (day) values (pg_temp.today() + 3);
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 3))$$, 'OR021', null, '#508 a closed day is refused');
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, '{"choice":"later"}')$$, '22023', null, '#508 an unknown answer is refused');
select throws_ok($$select pg_temp.place('06', 'Bakı daxili', 'Bakı', 5, '{"choice":"date"}')$$, '22023', null, '#508 a date answer needs the date');
select is((select count(*)::int from public.orders where id = pg_temp.o('06')), 0, '#508 a refused order leaves nothing');
select is((select count(*)::int from public.order_items where order_id = pg_temp.o('06')), 0, '#508 and no line');

-- #508: the day list and the check agree, day by day.
select is((select count(*)::int from public.delivery_day_options(pg_temp.m('Bakı daxili'))), 29, '#508 30 days ahead from tomorrow, less one closed');
select is((select min(day) from public.delivery_day_options(pg_temp.m('Bakı daxili'))), pg_temp.today() + 1, '#508 the first day offered');
select is((select max(day) from public.delivery_day_options(pg_temp.m('Bakı daxili'))), pg_temp.today() + 30, '#508 the last day offered');
select ok((select bool_and(slots is null) from public.delivery_day_options(pg_temp.m('Bakı daxili'))), '#508 no slots defined: none is asked');

-- #508: slots. One for delivery with 1 place, one for pickup without a limit. #617: they count only with the store's
-- switch on; a lead time of 0 keeps these checks independent of the hour the test runs (delivery_slot_switch.test.sql).
select pg_temp.setting('delivery_slots_enabled', 'true');
select pg_temp.setting('delivery_slot_lead_minutes', '0');
insert into public.delivery_slots (id, is_pickup, start_time, end_time, capacity) values
  ('00000000-0000-4000-8000-000000508d01', false, '10:00', '14:00', 1),
  ('00000000-0000-4000-8000-000000508d02', false, '14:00', '18:00', null),
  ('00000000-0000-4000-8000-000000508d03', true, '00:00', '23:59', null);
select throws_ok($$insert into public.delivery_slots (is_pickup, start_time, end_time) values (false, '18:00', '10:00')$$, '23514', null, '#508 a slot ends after it starts');
select throws_ok($$select pg_temp.place('07', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 1))$$, 'OR021', null, '#508 with slots the hours are required');
select throws_ok($$select pg_temp.place('07', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 1, '00000000-0000-4000-8000-000000508d03'))$$, 'OR021', null, '#508 a pickup slot is not for delivery');
select lives_ok($$select pg_temp.place('08', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 1, '00000000-0000-4000-8000-000000508d01'))$$, '#508 the only place is taken');
select is((select row(delivery_slot_id, delivery_slot_start, delivery_slot_end)::text from public.orders where id = pg_temp.o('08')),
  '(00000000-0000-4000-8000-000000508d01,10:00:00,14:00:00)', '#508 the order keeps the hours');
select throws_ok($$select pg_temp.place('09', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 1, '00000000-0000-4000-8000-000000508d01'))$$, 'OR022', null, '#508 the next order finds it full');
select lives_ok($$select pg_temp.place('09', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 2, '00000000-0000-4000-8000-000000508d01'))$$, '#508 the same hours on another day are free');
select lives_ok($$select pg_temp.place('10', 'Bakı daxili', 'Bakı', 5, '{"choice":"asap"}')$$, '#508 as soon as possible takes no slot');
select is((select slots->0->>'full' from public.delivery_day_options(pg_temp.m('Bakı daxili')) where day = pg_temp.today() + 1), 'true', '#508 the list shows the full slot');
select is((select slots->1->>'full' from public.delivery_day_options(pg_temp.m('Bakı daxili')) where day = pg_temp.today() + 1), 'false', '#508 and the free one');
select is((select min(day) from public.delivery_day_options(pg_temp.m('Mağazadan götürmə'))), pg_temp.today() + 1, '#508 today is not offered when its only slot has started');
select throws_ok($$select pg_temp.place('11', 'Mağazadan götürmə', null, 0, pg_temp.on_day(pg_temp.today(), '00000000-0000-4000-8000-000000508d03'))$$, 'OR021', null, '#508 a slot that has started is refused');
select public.set_order_status(pg_temp.o('08'), 'cancelled', '00000000-0000-4000-8000-000000508a01');
select lives_ok($$select pg_temp.place('12', 'Bakı daxili', 'Bakı', 5, pg_temp.on_day(pg_temp.today() + 1, '00000000-0000-4000-8000-000000508d01'))$$, '#508 a cancelled order gives the place back');

-- Staff move the order to pickup: the day and hours stay readable, the place is free again.
select lives_ok($$select public.edit_order_with_delivery(pg_temp.o('12'), '00000000-0000-4000-8000-000000508a01', null, null, 10, 0, null, pg_temp.m('Mağazadan götürmə'))$$, '#508 a move to pickup');
select is((select row(delivery_slot_id, delivery_slot_start, promised_from)::text from public.orders where id = pg_temp.o('12')),
  row(null::uuid, '10:00'::time, pg_temp.today() + 1)::text, '#508 it keeps the day and hours, not the place');
delete from public.delivery_slots where id = '00000000-0000-4000-8000-000000508d01';
select is((select row(delivery_slot_id, delivery_slot_start, promised_from)::text from public.orders where id = pg_temp.o('09')),
  row(null::uuid, '10:00'::time, pg_temp.today() + 2)::text, '#508 a deleted slot leaves the hours on the order');

-- #508: the two views.
select is((select count(*)::int from public.order_aged_holds where id = pg_temp.o('05')), 0, '#508 an order due in 30 days is not an aged hold');
select is((select count(*)::int from public.order_aged_holds where id in (pg_temp.o('01'), pg_temp.o('03'), pg_temp.o('09'))), 3, '#508 an order due within 2 days still is');
select is((select closed_day from public.order_marks where order_id = pg_temp.o('09')), false, '#508 E-03 not flagged');
insert into public.delivery_closed_days (day) values (pg_temp.today() + 2);
select is((select closed_day from public.order_marks where order_id = pg_temp.o('09')), true, '#508 E-03 the day was closed later: flagged');
select is((select closed_day from public.order_marks where order_id = pg_temp.o('02')), false, '#508 E-03 an order without a chosen day is not');
select is((select promised_from from public.orders where id = pg_temp.o('09')), pg_temp.today() + 2, '#508 E-03 its day does not move');

-- The same flag as the admin's browser reads it, and as the customer does.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000508a01","role":"authenticated"}', true);
select is((select closed_day from public.order_marks where order_id = pg_temp.o('09')), true, '#508 E-03 the owner sees the flag in the browser');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000508a03","role":"authenticated"}', true);
select is((select count(*)::int from public.delivery_closed_days), 0, 'a customer reads no closed day');
reset role;
select set_config('request.jwt.claims', '', true);

-- Rights: the API role writes both tables; only the API reads the day list.
select ok(not has_table_privilege('authenticated', 'public.delivery_slots', 'SELECT') and not has_table_privilege('authenticated', 'public.delivery_closed_days', 'INSERT') and not has_table_privilege('anon', 'public.delivery_closed_days', 'SELECT'), 'no browser access beyond reading the closed days');
select ok(has_table_privilege('store_api', 'public.delivery_slots', 'INSERT') and has_table_privilege('store_api', 'public.delivery_closed_days', 'DELETE'), 'the API writes them');
select ok(has_function_privilege('store_api', 'public.delivery_day_options(uuid)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.delivery_day_options(uuid)', 'EXECUTE'), 'the API reads the day list');
select ok(not has_function_privilege('store_api', 'public.apply_order_schedule(uuid, jsonb)', 'EXECUTE'), 'apply_order_schedule is internal');
select is((select count(*)::int from public.delivery_method_windows()), 5, 'one window for each switched-on method');
select * from finish();
rollback;
