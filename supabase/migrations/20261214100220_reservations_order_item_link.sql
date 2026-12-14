-- S4 WP1 (docs/archive/design-notes/s4-stock-flows.md §1): an online order holds its stock with one order_hold reservation per
-- order line, so every available-stock sum that reads reservations already counts it. The hold names its line.
-- An order_hold is made only by place_order (reserve_order_stock); create_reservation no longer accepts one (ST018),
-- so POST /admin/reservations cannot make a hold that no order owns.
-- Existing rows: order_item_id is null (no order hold was linked before S4; old fulfilled holds stay unlinked).
-- Applies to an empty database and to one with rows.
-- Also release_order_holds: releases an order's active holds when it is cancelled before courier assignment,
-- called by set_order_status (20261214100500). Internal: no client role may execute it.
ALTER TABLE public.reservations ADD COLUMN order_item_id uuid;
-- A hold goes with its order line (an order line is deleted only with its order, by a purge or a test cleanup).
ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_order_item_id_fkey FOREIGN KEY (store_id, order_item_id)
  REFERENCES public.order_items(store_id, id) ON DELETE CASCADE;
ALTER TABLE public.reservations
  ADD CONSTRAINT chk_reservations_order_item_order_hold CHECK (order_item_id IS NULL OR hold_type = 'order_hold');
CREATE UNIQUE INDEX uq_reservations_active_order_item ON public.reservations (order_item_id) WHERE status = 'active';
CREATE INDEX idx_reservations_order_item ON public.reservations (order_item_id) WHERE order_item_id IS NOT NULL;

COMMENT ON COLUMN public.reservations.order_item_id IS
  'The order line an order_hold reserves for (S4). Null for deposit and cart holds.';

-- create_reservation: body, SECURITY DEFINER, search_path and grants from 20261213153050; only the hold type
-- check changes, so order_hold is refused here.
CREATE OR REPLACE FUNCTION public.create_reservation(p_variant_id uuid, p_quantity numeric, p_customer_name text, p_customer_phone text, p_agreed_price numeric, p_paid_amount numeric DEFAULT 0, p_hold_type text DEFAULT 'deposit'::text, p_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_actor_id uuid DEFAULT NULL::uuid, p_reservation_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_on_hand numeric(12,3);
  v_track_stock boolean;
  v_reserved numeric(12,3);
  v_available numeric(12,3);
  v_res_number text;
  v_res public.reservations%ROWTYPE;
BEGIN
  -- Stock audit AR-18: the variant must belong to the caller's store before it is read or locked.
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Reservation quantity must be greater than zero' USING ERRCODE = 'ST018';
  END IF;
  IF p_agreed_price IS NULL OR p_agreed_price < 0 THEN
    RAISE EXCEPTION 'Agreed price must be non-negative' USING ERRCODE = 'ST018';
  END IF;
  IF p_paid_amount IS NULL OR p_paid_amount < 0 OR p_paid_amount > p_agreed_price THEN
    RAISE EXCEPTION 'Paid amount cannot be negative or exceed agreed price' USING ERRCODE = 'ST018';
  END IF;
  -- S4: an order_hold belongs to an order line and is made only when the order is placed.
  IF p_hold_type IS NULL OR p_hold_type NOT IN ('deposit', 'cart_hold') THEN
    RAISE EXCEPTION 'Invalid hold_type: %', p_hold_type USING ERRCODE = 'ST018';
  END IF;
  IF p_customer_name IS NULL OR char_length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'Customer name is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_customer_phone IS NULL OR char_length(trim(p_customer_phone)) = 0 THEN
    RAISE EXCEPTION 'Customer phone is required' USING ERRCODE = 'ST018';
  END IF;

  -- Lock the variant row to serialize concurrent holds against the same unit.
  SELECT pv.on_hand, pv.track_stock INTO v_on_hand, v_track_stock
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', p_variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Cannot create reservation for non-tracked variant %', p_variant_id USING ERRCODE = 'ST030';
  END IF;

  SELECT COALESCE(SUM(r.quantity), 0) INTO v_reserved
  FROM public.reservations AS r
  WHERE r.variant_id = p_variant_id
    AND r.status = 'active';

  v_available := v_on_hand - v_reserved;
  IF v_available < p_quantity THEN
    RAISE EXCEPTION 'ST014: Insufficient available stock for variant % (available: %, requested: %)',
      p_variant_id, GREATEST(0, v_available), p_quantity USING ERRCODE = 'ST014';
  END IF;

  v_res_number := COALESCE(
    NULLIF(trim(p_reservation_number), ''),
    'RES-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))
  );

  INSERT INTO public.reservations (
    reservation_number, variant_id, quantity, customer_name, customer_phone,
    hold_type, status, agreed_price, paid_amount, notes, expires_at, created_by
  ) VALUES (
    v_res_number, p_variant_id, p_quantity, trim(p_customer_name), trim(p_customer_phone),
    p_hold_type, 'active', p_agreed_price, p_paid_amount, p_notes, p_expires_at, p_actor_id
  )
  RETURNING * INTO v_res;

  RETURN to_jsonb(v_res);
END;
$function$;

CREATE FUNCTION public.release_order_holds(p_order_id uuid, p_actor_id uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.reservations AS r
  SET status = 'released', released_by = p_actor_id, released_at = now(), release_reason = 'Order cancelled',
      updated_at = now()
  WHERE r.order_item_id IN (SELECT oi.id FROM public.order_items AS oi WHERE oi.order_id = p_order_id)
    AND r.status = 'active';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.release_order_holds(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;
