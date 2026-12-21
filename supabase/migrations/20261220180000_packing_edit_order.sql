-- #499 (BR-20, AU-07): an item missing or damaged at packing. edit_order lets preparing and ready_for_dispatch through
-- only while edit_packed_order runs for that order (transaction-local app.packing_edit), and takes no holds for a ready
-- order, whose units are already out (edit_packed_order moves only the difference). The plain edit stays limited to
-- pending and phone_verified. A raised total waits for the customer's yes: the reconfirm guard now also covers the move
-- to shipped and a pickup order's hand-over from ready_for_dispatch (a typed fee on a ready order: 20261220180200).

CREATE OR REPLACE FUNCTION public.edit_order(p_order uuid, p_actor uuid, p_contact jsonb, p_items jsonb, p_subtotal numeric, p_discount numeric, p_set_fee boolean, p_fee numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_new_total numeric(10,2);
  v_sum numeric;
  v_reconfirm boolean := false;
  v_agreed numeric(10,2);
  v_text text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.id, o.status, o.total_azn, o.subtotal_azn, o.discount_azn, o.delivery_fee_azn, o.stock_taken_at_placement,
         o.confirmed_total
  INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  -- #499 (BR-20): preparing and ready_for_dispatch only through edit_packed_order, which sets app.packing_edit.
  IF v_order.status NOT IN ('pending'::public.order_status, 'phone_verified'::public.order_status)
     AND NOT (v_order.status IN ('preparing'::public.order_status, 'ready_for_dispatch'::public.order_status)
              AND COALESCE(current_setting('app.packing_edit', true), '') = p_order::text) THEN
    RAISE EXCEPTION 'Order % is % and cannot be edited', p_order, v_order.status USING ERRCODE = 'OR001';
  END IF;
  IF p_items IS NOT NULL AND v_order.stock_taken_at_placement THEN
    RAISE EXCEPTION 'The lines of an order placed before S4 are not edited' USING ERRCODE = 'OR002';
  END IF;

  -- Contact: a missing key keeps the value; name, phone and address cannot become empty.
  IF p_contact IS NOT NULL THEN
    FOREACH v_text IN ARRAY ARRAY['customer_name', 'customer_phone', 'delivery_address'] LOOP
      IF p_contact ? v_text AND COALESCE(btrim(p_contact->>v_text), '') = '' THEN
        RAISE EXCEPTION '% cannot be empty', v_text USING ERRCODE = '22023';
      END IF;
    END LOOP;
    UPDATE public.orders AS o SET
      customer_name = CASE WHEN p_contact ? 'customer_name' THEN btrim(p_contact->>'customer_name') ELSE o.customer_name END,
      customer_phone = CASE WHEN p_contact ? 'customer_phone' THEN btrim(p_contact->>'customer_phone') ELSE o.customer_phone END,
      delivery_address = CASE WHEN p_contact ? 'delivery_address' THEN btrim(p_contact->>'delivery_address') ELSE o.delivery_address END,
      notes = CASE WHEN p_contact ? 'notes' THEN NULLIF(btrim(p_contact->>'notes'), '') ELSE o.notes END
    WHERE o.id = p_order;
  END IF;

  IF p_items IS NOT NULL THEN
    IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
      RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) AS i
               WHERE (i->>'quantity')::integer IS NULL OR (i->>'quantity')::integer <= 0) THEN
      RAISE EXCEPTION 'A line needs a whole quantity above 0' USING ERRCODE = '22023';
    END IF;
    -- Kept lines must be lines of this order, each named once.
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) AS i
               WHERE i ? 'item_id' AND NOT EXISTS (
                 SELECT 1 FROM public.order_items AS oi
                 WHERE oi.id = (i->>'item_id')::uuid AND oi.order_id = p_order))
       OR (SELECT count(*) FROM jsonb_array_elements(p_items) AS i WHERE i ? 'item_id')
          <> (SELECT count(DISTINCT i->>'item_id') FROM jsonb_array_elements(p_items) AS i WHERE i ? 'item_id') THEN
      RAISE EXCEPTION 'A kept line must be a line of this order, named once' USING ERRCODE = 'OR012';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) AS i
               WHERE NOT i ? 'item_id'
                 AND (i->>'line_total')::numeric
                     IS DISTINCT FROM round((i->>'product_price_snapshot')::numeric * (i->>'quantity')::integer, 2)) THEN
      RAISE EXCEPTION 'A line total must be its price times its whole quantity' USING ERRCODE = '22023';
    END IF;

    PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT x.id::uuid
      FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
      WHERE NOT i ? 'item_id' AND x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
    PERFORM public.assert_rows_in_store('products', ARRAY(SELECT x.id::uuid
      FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
      WHERE NOT i ? 'item_id' AND x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));

    -- The variants of the old lines and of the new lines, by id.
    PERFORM 1 FROM public.product_variants AS pv
    WHERE pv.id IN (
      SELECT l.variant_id FROM public.order_item_variants(p_order) AS l
      UNION
      SELECT COALESCE(
        (SELECT v.id FROM public.product_variants AS v WHERE v.id = (i->>'variant_id')::uuid),
        (SELECT v.id FROM public.product_variants AS v
         WHERE v.product_id = (coalesce(i->>'variant_id', i->>'product_id'))::uuid AND v.is_default = true LIMIT 1))
      FROM jsonb_array_elements(p_items) AS i WHERE NOT i ? 'item_id')
    ORDER BY pv.id
    FOR UPDATE;

    -- Release the order's holds; they are taken again below for the new lines.
    UPDATE public.reservations AS r
    SET status = 'released', released_by = p_actor, released_at = now(), release_reason = 'Order edited',
        updated_at = now()
    WHERE r.order_item_id IN (SELECT oi.id FROM public.order_items AS oi WHERE oi.order_id = p_order)
      AND r.status = 'active';

    -- Removed lines: keep their released holds as history without the line link, then drop the line.
    UPDATE public.reservations AS r SET order_item_id = NULL, updated_at = now()
    WHERE r.order_item_id IN (
      SELECT oi.id FROM public.order_items AS oi
      WHERE oi.order_id = p_order
        AND oi.id NOT IN (SELECT (i->>'item_id')::uuid FROM jsonb_array_elements(p_items) AS i WHERE i ? 'item_id'));
    DELETE FROM public.order_items AS oi
    WHERE oi.order_id = p_order
      AND oi.id NOT IN (SELECT (i->>'item_id')::uuid FROM jsonb_array_elements(p_items) AS i WHERE i ? 'item_id');

    -- Kept lines: new quantity at the line's own price.
    UPDATE public.order_items AS oi
    SET quantity = k.quantity,
        line_total = round(oi.product_price_snapshot * k.quantity, 2)
    FROM (SELECT (i->>'item_id')::uuid AS item_id, (i->>'quantity')::integer AS quantity
          FROM jsonb_array_elements(p_items) AS i WHERE i ? 'item_id') AS k
    WHERE oi.id = k.item_id AND oi.order_id = p_order;

    INSERT INTO public.order_items (
      order_id, product_id, variant_id, quantity, product_price_snapshot,
      product_title_snapshot, variant_title_snapshot, sku_snapshot, line_total
    )
    SELECT p_order, r.product_id, r.variant_id, r.quantity, r.product_price_snapshot,
           r.product_title_snapshot, r.variant_title_snapshot, r.sku_snapshot, r.line_total
    FROM jsonb_to_recordset((SELECT jsonb_agg(i) FROM jsonb_array_elements(p_items) AS i WHERE NOT i ? 'item_id')) AS r(
      product_id uuid, variant_id uuid, quantity integer, product_price_snapshot numeric,
      product_title_snapshot text, variant_title_snapshot text, sku_snapshot text, line_total numeric
    );

    -- #499: a ready order's units are already out; edit_packed_order moves only the difference.
    IF NOT (v_order.status = 'ready_for_dispatch'::public.order_status
            AND COALESCE(current_setting('app.packing_edit', true), '') = p_order::text) THEN
      PERFORM public.reserve_order_stock(p_order, p_actor);
    END IF;
  END IF;

  SELECT COALESCE(sum(oi.line_total), 0) INTO v_sum FROM public.order_items AS oi WHERE oi.order_id = p_order;
  IF p_subtotal IS DISTINCT FROM v_sum THEN
    RAISE EXCEPTION 'The order changed while it was edited (subtotal % vs %)', p_subtotal, v_sum USING ERRCODE = 'OR013';
  END IF;
  IF p_discount IS NULL OR p_discount < 0 OR p_discount > v_sum THEN
    RAISE EXCEPTION 'Discount must be between 0 and the subtotal' USING ERRCODE = '22023';
  END IF;
  IF p_set_fee AND p_fee IS NOT NULL AND p_fee < 0 THEN
    RAISE EXCEPTION 'Delivery fee cannot be negative' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders AS o
  SET subtotal_azn = v_sum,
      discount_azn = p_discount,
      delivery_fee_azn = CASE WHEN p_set_fee THEN p_fee ELSE o.delivery_fee_azn END
  WHERE o.id = p_order
  RETURNING o.total_azn INTO v_new_total;

  -- Compared with the total the customer agreed to (an earlier raise may still wait for their yes).
  v_agreed := COALESCE(v_order.confirmed_total, v_order.total_azn);
  IF v_order.status = 'phone_verified'::public.order_status AND v_new_total > v_agreed THEN
    UPDATE public.orders AS o SET confirmed_total = v_agreed WHERE o.id = p_order;
    v_reconfirm := true;
  ELSIF v_order.confirmed_total IS NOT NULL THEN
    UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order;
  END IF;

  RETURN jsonb_build_object(
    'status', v_order.status::text,
    'old_total', v_order.total_azn,
    'new_total', v_new_total,
    'reconfirm', v_reconfirm
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_order_reconfirm()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- #499: a total raised at packing (ready_for_dispatch) holds the order back from shipped, and a pickup order from
  -- its hand-over, until the customer agrees (an answered call).
  IF (NEW.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status)
      OR (NEW.status = 'delivered'::public.order_status AND OLD.status = 'ready_for_dispatch'::public.order_status))
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.confirmed_total IS NOT NULL THEN
    RAISE EXCEPTION 'The customer has not confirmed the new total % yet', NEW.total_azn USING ERRCODE = 'OR008';
  END IF;
  RETURN NEW;
END;
$function$;
