-- S16 launch gate, isolation review (docs/archive/audits/s16-isolation-review.md, findings D1, D2, D3, D5).
-- Four functions the API calls through the service-role client read a row by id without checking its store.
-- RLS does not apply to that client, so only the store_api write guard stopped the writes, and the reads
-- answered with another store's values or error codes. Each now asserts the store of every id it takes, as
-- the S1-S15 functions already do (public.assert_row_in_store, 20261207230000). Bodies are copied from their
-- latest definitions (named per function); only the assert lines are new. Signatures, invoker rights and grants
-- are unchanged (CREATE OR REPLACE keeps grants). No rows change, so this applies to an empty database and to
-- one with rows.

-- set_order_delivery_fee: source 20261215140700_set_order_delivery_fee_method.sql.
CREATE OR REPLACE FUNCTION public.set_order_delivery_fee(p_actor uuid, p_order uuid, p_fee numeric)
 RETURNS TABLE(old_fee numeric, new_fee numeric, total_azn numeric, status text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_fee numeric;
  v_old_total numeric;
  v_status public.order_status;
  v_new_total numeric;
  v_store uuid;
  v_method uuid;
  v_agreed numeric;
BEGIN
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.delivery_fee_azn, o.total_azn, o.status, o.store_id, o.delivery_method_id,
         COALESCE(o.confirmed_total, o.total_azn)
  INTO v_old_fee, v_old_total, v_status, v_store, v_method, v_agreed
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'ST050';
  END IF;

  IF v_status IN ('delivered', 'cancelled', 'refused_at_delivery') THEN
    RAISE EXCEPTION 'Order status closed for fee modification' USING ERRCODE = 'ST051';
  END IF;

  IF v_old_fee IS NOT NULL AND v_old_fee = p_fee THEN
    old_fee := v_old_fee;
    new_fee := p_fee;
    total_azn := v_old_total;
    status := v_status::text;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_method IS NOT NULL THEN
    RAISE EXCEPTION 'The fee of this order comes from its delivery method' USING ERRCODE = 'DL010';
  END IF;

  UPDATE public.orders AS o
  SET delivery_fee_azn = p_fee
  WHERE o.id = p_order
  RETURNING o.total_azn INTO v_new_total;

  -- A first fee (none before) is the usual step on the way to a courier: it asks nothing. A changed fee does.
  IF v_old_fee IS NOT NULL THEN
    IF v_status = 'phone_verified'::public.order_status AND v_new_total > v_agreed THEN
      UPDATE public.orders AS o SET confirmed_total = v_agreed WHERE o.id = p_order;
    ELSE
      UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
    END IF;
  END IF;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'set_delivery_fee',
    'order',
    p_order,
    jsonb_build_object(
      'old_fee', v_old_fee,
      'new_fee', p_fee,
      'old_total', v_old_total,
      'new_total', v_new_total
    )
  );

  old_fee := v_old_fee;
  new_fee := p_fee;
  total_azn := v_new_total;
  status := v_status::text;
  RETURN NEXT;
  RETURN;
END;
$function$;

-- set_user_role: source 20261213190100_set_user_role_one_owner.sql.
CREATE OR REPLACE FUNCTION public.set_user_role(p_actor uuid, p_user uuid, p_role text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_role text;
  v_store uuid;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  PERFORM public.assert_row_in_store('users', p_actor);
  IF p_role IS NULL OR p_role NOT IN ('customer', 'staff', 'courier', 'admin') THEN
    RAISE EXCEPTION 'Unknown role' USING ERRCODE = 'ST045';
  END IF;

  SELECT role, store_id INTO v_old_role, v_store
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF v_old_role = p_role THEN
    RETURN v_old_role;
  END IF;

  IF v_old_role = 'admin' THEN
    RAISE EXCEPTION 'The owner role cannot be changed here' USING ERRCODE = 'ST043';
  END IF;

  IF p_role = 'admin' THEN
    PERFORM pg_advisory_xact_lock(hashtext('users.owner:' || coalesce(v_store::text, '')));
    IF EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.role = 'admin' AND u.id <> p_user AND u.store_id IS NOT DISTINCT FROM v_store
    ) THEN
      RAISE EXCEPTION 'This store already has an owner' USING ERRCODE = 'ST044';
    END IF;
  END IF;

  UPDATE public.users
  SET role = p_role
  WHERE id = p_user;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role)
  );

  RETURN v_old_role;
END;
$function$;

-- place_order: source 20261214100400_place_order_reserves.sql.
CREATE OR REPLACE FUNCTION public.place_order(
  p_order_id uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_subtotal numeric,
  p_discount numeric,
  p_total numeric,
  p_items jsonb,
  p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL,
  p_coupon_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_coupon public.coupons%ROWTYPE;
  v_user_uses integer;
BEGIN
  PERFORM public.assert_row_in_store('coupons', p_coupon_id);
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'P0001';
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.is_active
       OR (v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at <= now()) THEN
      RAISE EXCEPTION 'coupon_unavailable' USING ERRCODE = 'P0001';
    END IF;
    IF v_coupon.max_uses IS NOT NULL AND v_coupon.max_uses > 0 AND v_coupon.used_count >= v_coupon.max_uses THEN
      RAISE EXCEPTION 'coupon_limit' USING ERRCODE = 'P0001';
    END IF;
    IF v_coupon.max_uses_per_user IS NOT NULL THEN
      SELECT count(*) INTO v_user_uses FROM public.coupon_usages
      WHERE coupon_id = p_coupon_id AND user_id = p_user_id;
      IF v_user_uses >= v_coupon.max_uses_per_user THEN
        RAISE EXCEPTION 'coupon_user_limit' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- S4 lock order: the coupon (above), then the variants of the order by id, before any row of the order is
  -- written. The order_items foreign keys would otherwise take a key-share lock on the variants first, and two
  -- orders for the same variant would deadlock when reserve_order_stock locks them for update.
  -- Stock audit AR-18: the lines' variants and products must belong to the caller's store before they are locked
  -- (as decrement_order_stock checked; a line's variant_id may name a product, so both ids go to both checks).
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_rows_in_store('products', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (
    SELECT COALESCE(
      (SELECT v.id FROM public.product_variants v WHERE v.id = (i->>'variant_id')::uuid),
      (SELECT v.id FROM public.product_variants v
       WHERE v.product_id = (coalesce(i->>'variant_id', i->>'product_id'))::uuid AND v.is_default = true LIMIT 1))
    FROM jsonb_array_elements(p_items) i)
  ORDER BY pv.id
  FOR UPDATE;

  INSERT INTO public.orders (
    id, user_id, status, customer_name, customer_phone, delivery_address, notes,
    subtotal_azn, discount_azn, delivery_fee_azn, total_azn, coupon_id, stock_taken_at_placement
  ) VALUES (
    p_order_id, p_user_id, 'pending', p_customer_name, p_customer_phone, p_delivery_address, p_notes,
    p_subtotal, p_discount, p_delivery_fee, p_total, p_coupon_id, false
  );

  INSERT INTO public.order_items (
    order_id, product_id, variant_id, quantity, product_price_snapshot,
    product_title_snapshot, variant_title_snapshot, sku_snapshot, line_total
  )
  SELECT p_order_id, r.product_id, r.variant_id, r.quantity, r.product_price_snapshot,
         r.product_title_snapshot, r.variant_title_snapshot, r.sku_snapshot, r.line_total
  FROM jsonb_to_recordset(p_items) AS r(
    product_id uuid, variant_id uuid, quantity integer, product_price_snapshot numeric,
    product_title_snapshot text, variant_title_snapshot text, sku_snapshot text, line_total numeric
  );

  -- Stock: one order_hold per tracked line; ST002/ST014 abort the whole call, so nothing is saved.
  PERFORM public.reserve_order_stock(p_order_id, p_user_id);

  INSERT INTO public.order_status_history (order_id, old_status, new_status, changed_by)
  VALUES (p_order_id, NULL, 'pending', p_user_id);

  IF p_coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = p_coupon_id;
    INSERT INTO public.coupon_usages (coupon_id, user_id, order_id)
    VALUES (p_coupon_id, p_user_id, p_order_id);
  END IF;

  RETURN p_order_id;
END;
$function$;

-- lock_courier_line: source 20261214100600_courier_unit_actions.sql.
CREATE OR REPLACE FUNCTION public.lock_courier_line(p_item_id uuid, p_actor_id uuid, p_owner_only boolean,
  OUT order_id uuid, OUT store_id uuid, OUT variant_id uuid, OUT line_quantity integer, OUT line_total numeric,
  OUT outstanding integer, OUT owed numeric)
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.assert_row_in_store('users', p_actor_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('order_items', p_item_id);
  IF p_owner_only AND NOT EXISTS (
    SELECT 1 FROM public.users AS u WHERE u.id = p_actor_id AND u.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only the owner can do this' USING ERRCODE = 'ST076';
  END IF;

  SELECT oi.order_id INTO order_id FROM public.order_items AS oi WHERE oi.id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order line not found: %', p_item_id USING ERRCODE = 'ST050';
  END IF;
  PERFORM 1 FROM public.orders AS o WHERE o.id = lock_courier_line.order_id FOR UPDATE;

  SELECT l.variant_id, l.quantity, l.line_total INTO variant_id, line_quantity, line_total
  FROM public.order_item_variants(lock_courier_line.order_id) AS l
  WHERE l.item_id = p_item_id;
  SELECT b.store_id, COALESCE(b.outstanding_quantity, 0), COALESCE(b.owed_amount, 0)
    INTO store_id, outstanding, owed
  FROM public.order_courier_balances AS b
  WHERE b.item_id = p_item_id;
  IF store_id IS NULL THEN
    SELECT oi.store_id INTO store_id FROM public.order_items AS oi WHERE oi.id = p_item_id;
    outstanding := 0;
    owed := 0;
  END IF;
END;
$function$;
