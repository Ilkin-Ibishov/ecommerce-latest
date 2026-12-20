-- #497 (FR-07, BR-16): every cancel records why and who. cancel_reason is the reason typed (1 to 500 characters);
-- cancelled_by_role is owner, staff, customer or system. Orders cancelled before this get the role of whoever made the
-- cancel in their history (system when nobody did); their reason stays empty.
ALTER TABLE public.orders
  ADD COLUMN cancel_reason text,
  ADD COLUMN cancelled_by_role text;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_cancel_reason_check
    CHECK (cancel_reason IS NULL OR char_length(btrim(cancel_reason)) BETWEEN 1 AND 500),
  ADD CONSTRAINT orders_cancelled_by_role_check
    CHECK (cancelled_by_role IS NULL OR cancelled_by_role IN ('owner', 'staff', 'customer', 'system'));

-- The backfill does not count as an edit of these orders.
ALTER TABLE public.orders DISABLE TRIGGER trg_orders_updated_at;
UPDATE public.orders AS o
SET cancelled_by_role = COALESCE((
  SELECT CASE u.role WHEN 'admin' THEN 'owner' WHEN 'customer' THEN 'customer' ELSE 'staff' END
  FROM public.order_status_history AS h
  JOIN public.users AS u ON u.id = h.changed_by AND u.store_id = h.store_id
  WHERE h.order_id = o.id AND h.new_status = 'cancelled'
  ORDER BY h.changed_at DESC
  LIMIT 1), 'system')
WHERE o.status = 'cancelled'::public.order_status AND o.cancelled_by_role IS NULL;
ALTER TABLE public.orders ENABLE TRIGGER trg_orders_updated_at;
