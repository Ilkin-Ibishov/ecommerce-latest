-- "Kim nə etdi" (owner's delegation 2026-12-24): lines written before audit_log_fill_labels (20261224100000 era)
-- have no name, so the feed says “adsız”. Give each such line the current name of the item it touched, when that
-- item still exists in the same store; a line about a deleted item stays without a name. Each filled line is marked
-- label_backfilled, so the rollback takes off exactly these names. A store with no such lines changes nothing.
-- Runs once; the trigger names every later line.
UPDATE public.audit_log a
SET changes = a.changes || jsonb_build_object('label', l.label, 'label_backfilled', true)
FROM (
  SELECT x.id, public.audit_entity_label_in(x.store_id, x.entity, x.entity_id) AS label
  FROM public.audit_log x
  WHERE x.entity_id IS NOT NULL AND jsonb_typeof(x.changes) = 'object' AND NOT (x.changes ? 'label')
) l
WHERE a.id = l.id AND l.label IS NOT NULL AND btrim(l.label) <> '';
