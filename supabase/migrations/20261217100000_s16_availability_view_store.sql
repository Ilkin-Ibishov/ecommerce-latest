-- S16 launch gate, isolation review (docs/archive/audits/s16-isolation-review.md, finding A1).
-- product_variant_availability is security_invoker, so store_api and signed-in users see only their store through
-- RLS. The API reads it through the service-role client, which RLS does not apply to, and GET
-- /admin/inventory/availability reads the whole view: a seller of one store got every store's stock. The view now
-- keeps only the caller's store (public.current_store_id(): the x-store-id header for service_role, the claim
-- for store_api, the user's store for authenticated). With no store at all (jobs, postgres) it keeps every row,
-- as before. Columns, types, security_invoker and grants are unchanged (source:
-- 20261213151300_reservation_holds_ignore_date_reorder_view.sql). No rows change.
CREATE OR REPLACE VIEW public.product_variant_availability WITH (security_invoker = true) AS
SELECT pv.id AS variant_id,
    pv.product_id,
    pv.sku,
    pv.price,
    pv.on_hand,
    COALESCE(r.active_reserved, 0::numeric)::numeric(12,3) AS reserved_quantity,
        CASE
            WHEN pv.track_stock = false THEN NULL::numeric
            ELSE GREATEST(0::numeric, pv.on_hand - COALESCE(r.active_reserved, 0::numeric))
        END::numeric(12,3) AS available_quantity,
        CASE
            WHEN pv.track_stock = false THEN 0::numeric(12,3)
            ELSE GREATEST(0::numeric, COALESCE(r.active_reserved, 0::numeric) - pv.on_hand)::numeric(12,3)
        END AS deficit_quantity,
    pv.track_stock
   FROM product_variants pv
     LEFT JOIN ( SELECT reservations.variant_id,
            sum(reservations.quantity) AS active_reserved
           FROM reservations
          WHERE reservations.status = 'active'::text
          GROUP BY reservations.variant_id) r ON r.variant_id = pv.id
  WHERE pv.store_id = (SELECT public.current_store_id())
     OR (SELECT public.current_store_id()) IS NULL;
