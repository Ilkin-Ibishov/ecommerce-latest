-- #715: audit lines written before 20261225120100 name an order by its id ("#C65753B7"). Give each such line the
-- order's number ("#1001"), so "Kim nə etdi" names an order the way the order pages do. Only a label that is exactly
-- the old id label of that same order in the same store is changed; a label a writer gave by hand is left alone. Each
-- changed line keeps the old label in label_before_number, so the rollback can put it back. A store with no such lines
-- changes nothing. Runs once; audit_entity_label_in names every later line by number.
-- Rollback: supabase/rollbacks/20261225120200_audit_order_label_backfill.down.sql
UPDATE public.audit_log a
SET changes = a.changes || jsonb_build_object('label', '#' || o.order_number::text, 'label_before_number', a.changes ->> 'label')
FROM public.orders o
WHERE a.entity IN ('order', 'orders')
  AND o.store_id = a.store_id
  AND o.id = a.entity_id
  AND jsonb_typeof(a.changes) = 'object'
  AND a.changes ->> 'label' = '#' || upper(left(o.id::text, 8));
