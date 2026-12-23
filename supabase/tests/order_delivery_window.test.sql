BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(16);

INSERT INTO public.stores (id, slug)
VALUES ('eeeeeeee-0000-4000-8000-000000000614', 'other-win-614');

-- The actor comes from auth.users (the signup trigger makes the public.users row); the owner role holds every permission.
INSERT INTO auth.users (id, email) VALUES ('dddddddd-0000-4000-8000-000000000614', 'owner614@example.invalid');
SET LOCAL session_replication_role = replica;
UPDATE public.users SET role = 'admin', store_role_id = NULL, full_name = 'Owner 614' WHERE id = 'dddddddd-0000-4000-8000-000000000614';
SET LOCAL session_replication_role = origin;

INSERT INTO public.delivery_slots (id, is_pickup, start_time, end_time, capacity)
VALUES ('ffffffff-0000-4000-8000-000000000614', false, '14:00'::time(0), '18:00'::time(0), 5);

-- Statuses are set directly with triggers off, to reach each stage.
SET LOCAL session_replication_role = replica;
INSERT INTO public.orders (id, status, source, entered_by, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, is_pickup)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000614', 'pending', 'phone', 'dddddddd-0000-4000-8000-000000000614', 'Test Delivery', '+994501112233', 'Baku 1', 10.00, 0, 0, 10.00, false),
  ('bbbbbbbb-0000-4000-8000-000000000614', 'ready_for_dispatch', 'phone', 'dddddddd-0000-4000-8000-000000000614', 'Test Pickup', '+994501112244', 'Shop', 10.00, 0, 0, 10.00, true),
  ('cccccccc-0000-4000-8000-000000000614', 'shipped', 'phone', 'dddddddd-0000-4000-8000-000000000614', 'Test Shipped', '+994501112255', 'Baku 2', 10.00, 0, 0, 10.00, false);
SET LOCAL session_replication_role = origin;

SELECT ok(
  (public.set_order_delivery_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '14:00'::time(0),
    '18:00'::time(0)
  )->>'changed')::boolean,
  'setting an agreed window returns changed=true'
);

SELECT is(
  (SELECT delivery_slot_id FROM public.orders WHERE id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  'ffffffff-0000-4000-8000-000000000614'::uuid,
  'keeps delivery_slot_id when hours match a store slot'
);

SELECT is(
  (SELECT delivery_slot_start::text || '-' || delivery_slot_end::text FROM public.orders WHERE id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  '14:00:00-18:00:00',
  'orders stores delivery_slot_start and delivery_slot_end'
);

SELECT is(
  (SELECT count(*)::int FROM public.order_window_changes WHERE order_id = 'aaaaaaaa-0000-4000-8000-000000000614' AND changed_by = 'dddddddd-0000-4000-8000-000000000614'),
  1,
  'setting a window appends a row to order_window_changes with changed_by'
);

SELECT ok(
  NOT (public.set_order_delivery_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '14:00'::time(0),
    '18:00'::time(0)
  )->>'changed')::boolean,
  'saving the identical window is a no-op'
);

SELECT is(
  (SELECT count(*)::int FROM public.order_window_changes WHERE order_id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  1,
  'a no-op save does not add a duplicate history row'
);

SELECT throws_ok(
  $$SELECT public.set_order_delivery_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '18:00'::time(0),
    '14:00'::time(0)
  )$$,
  'OR024',
  NULL,
  'refuses start time after end time'
);

SELECT throws_ok(
  $$SELECT public.set_order_delivery_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date - 1),
    '10:00'::time(0),
    '12:00'::time(0)
  )$$,
  'OR024',
  NULL,
  'refuses a day in the past (Asia/Baku)'
);

SELECT throws_ok(
  $$SELECT public.set_order_delivery_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '10:00'::time(0),
    NULL
  )$$,
  'OR024',
  NULL,
  'refuses a half-specified time range'
);

SELECT ok(
  (public.set_order_delivery_window(
    'bbbbbbbb-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '11:00'::time(0),
    '13:00'::time(0)
  )->>'changed')::boolean,
  'pickup order window remains editable at ready_for_dispatch'
);

SELECT throws_ok(
  $$SELECT public.set_order_delivery_window(
    'cccccccc-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 1),
    '10:00'::time(0),
    '12:00'::time(0)
  )$$,
  'OR023',
  NULL,
  'delivery order window is closed once shipped'
);

-- Atomic confirm: refused window rolls back status change.
SELECT throws_ok(
  $$SELECT * FROM public.confirm_order_with_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date - 1),
    '10:00'::time(0),
    '12:00'::time(0)
  )$$,
  'OR024',
  NULL,
  'confirm_order_with_window refuses past day'
);

SELECT is(
  (SELECT status::text FROM public.orders WHERE id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  'pending',
  'order stays pending when confirm_order_with_window fails'
);

-- Atomic confirm: a valid window confirms the order and records the window in one step.
SELECT is(
  (SELECT new_status FROM public.confirm_order_with_window(
    'aaaaaaaa-0000-4000-8000-000000000614',
    'dddddddd-0000-4000-8000-000000000614',
    ((now() AT TIME ZONE 'Asia/Baku')::date + 2),
    '10:00'::time(0),
    '12:00'::time(0)
  )),
  'phone_verified',
  'confirm_order_with_window confirms a pending order'
);

SELECT is(
  (SELECT row(status::text, promised_from = ((now() AT TIME ZONE 'Asia/Baku')::date + 2), delivery_slot_start::text)::text
   FROM public.orders WHERE id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  '(phone_verified,t,10:00:00)',
  'the confirmed order carries the agreed window'
);

-- Cross-store isolation: another store cannot read order_window_changes.
SET LOCAL request.headers = '{"x-store-id":"eeeeeeee-0000-4000-8000-000000000614"}';
SET LOCAL ROLE store_api;
SELECT is(
  (SELECT count(*)::int FROM public.order_window_changes WHERE order_id = 'aaaaaaaa-0000-4000-8000-000000000614'),
  0,
  'another store cannot read order_window_changes'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
