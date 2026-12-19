-- #493 (docs/design-notes/delivery-v2-phase-1.md §2, spec §4.2): order status model v2.
-- courier_assigned meant three things (courier chosen, ready for pickup, handed to post), so it becomes
-- ready_for_dispatch: packed and ready to go out. preparing is an optional step before it (store setting
-- delivery_preparing_step), delivery_failed is a delivery attempt that did not reach the customer (#496 records why).
-- RENAME VALUE keeps the value's place and every existing row, CHECK and view that holds it: orders in
-- courier_assigned read as ready_for_dispatch afterwards, on an empty database nothing else happens.
-- order_status_history keeps its old text ('courier_assigned') because it stores text, which is the record as it was.
-- The new values are only added here; functions that use them follow in later files, because Postgres does not let a
-- value added in a transaction be used before that transaction commits.
ALTER TYPE public.order_status RENAME VALUE 'courier_assigned' TO 'ready_for_dispatch';
ALTER TYPE public.order_status ADD VALUE 'preparing' AFTER 'phone_verified';
ALTER TYPE public.order_status ADD VALUE 'delivery_failed' AFTER 'shipped';
