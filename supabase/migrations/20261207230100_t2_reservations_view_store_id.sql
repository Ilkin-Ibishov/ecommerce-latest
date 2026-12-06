-- T2 PR 6b: reservations_view exposes store_id (appended as the last column) so the API can filter it by store.
CREATE OR REPLACE VIEW public.reservations_view WITH (security_invoker = true) AS
 SELECT id,
    reservation_number,
    variant_id,
    quantity,
    customer_name,
    customer_phone,
    hold_type,
    status,
        CASE
            WHEN ((status = 'active'::text) AND (expires_at IS NOT NULL) AND (expires_at < now())) THEN 'expired'::text
            ELSE status
        END AS effective_status,
    agreed_price,
    paid_amount,
    notes,
    expires_at,
    created_by,
    fulfilled_by,
    fulfilled_at,
    released_by,
    released_at,
    release_reason,
    created_at,
    updated_at,
    store_id
   FROM public.reservations r;
