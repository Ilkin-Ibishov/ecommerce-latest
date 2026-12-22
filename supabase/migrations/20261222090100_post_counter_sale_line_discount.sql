-- post_counter_sale takes a discount per line (discount_type percent | amount, discount_value): it checks it (ST096),
-- refuses one on a gift box for everyone (ST097, rules §5), works out line_discount itself and stores all three. The
-- 0.00 guard (ST093-ST095) and the seller's discount limit now count it, and in a sale that has one, prices less every
-- discount must give the net lines and the total (ST023). A sale without one takes the same path as before.
-- Source: 20261221110300_rbac_counter_sale_functions.sql. Signature, SECURITY DEFINER, search_path and grants are
-- unchanged (CREATE OR REPLACE keeps grants). No rows change, so it applies to an empty database and to one with data.
-- This must be live before an API that prices line discounts: the old body ignores them and the limit with them.
-- Rollback: supabase/rollbacks/20261222090100_post_counter_sale_line_discount.down.sql
CREATE OR REPLACE FUNCTION public.post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_id uuid := (p_sale->>'id')::uuid;
  v_existing_hash text;
  v_posting timestamptz := now();
  v_total numeric(12,2) := (p_sale->>'total_amount')::numeric;
  v_inserted integer;
  v_wanted integer;
  v_locked integer;
  v_corrections jsonb;
  v_store uuid := public.default_store_id();
  v_override boolean;
  v_payments jsonb;
  v_header_method text;
  v_debt numeric(12,2) := 0;
  v_customer uuid;
  v_settings public.counter_settings;
  v_has_zero boolean := false;
  v_list_total numeric;
  v_cuts numeric;
  v_cost numeric;
  v_reasons text[] := ARRAY[]::text[];
  v_debt_row record;
BEGIN
  -- Lock order (design note S4): 1. the sale is its own insert; 2. every variant of the sale, by id, before any
  -- movement; 3. cost rows (counter_sale_line_costs, variant_costs) only after, through the line and movement triggers.
  -- Stock audit AR-18: the sale id and every line's variant must belong to the caller's store before any read.
  PERFORM public.assert_row_in_store('counter_sales', v_id);
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_sale->'lines') = 'array' THEN p_sale->'lines' ELSE '[]'::jsonb END) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.require_permission(p_session_user, ARRAY['counter.manage']);
  SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
  IF FOUND THEN
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  IF jsonb_array_length(COALESCE(p_sale->'lines', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'A counter sale needs at least one line' USING ERRCODE = 'ST024';
  END IF;
  SELECT count(DISTINCT (l->>'variant_id')::uuid) INTO v_wanted
  FROM jsonb_array_elements(p_sale->'lines') l;
  WITH locked AS (
    SELECT pv.id FROM public.product_variants pv
    WHERE pv.id IN (SELECT (l->>'variant_id')::uuid FROM jsonb_array_elements(p_sale->'lines') l)
    ORDER BY pv.id
    FOR UPDATE
  )
  SELECT count(*) INTO v_locked FROM locked;
  IF v_locked <> v_wanted THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  -- S4 till correction (rule §3): "I counted, there are N" on a line, at most once per item, for a tracked item
  -- with no active reservation, N whole, above the locked on hand and at most the cart's quantity of that item.
  SELECT jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'counted', c.counted) ORDER BY c.variant_id)
  INTO v_corrections
  FROM (
    SELECT (l->>'variant_id')::uuid AS variant_id, (l->>'counted_quantity')::integer AS counted
    FROM jsonb_array_elements(p_sale->'lines') l
    WHERE jsonb_typeof(l->'counted_quantity') IS DISTINCT FROM 'null' AND l ? 'counted_quantity'
  ) c;
  IF v_corrections IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      GROUP BY c.variant_id HAVING count(*) > 1
    ) OR EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.product_variants pv ON pv.id = c.variant_id
      WHERE pv.track_stock IS NOT TRUE
    ) THEN
      RAISE EXCEPTION 'A till correction needs one line per stock-tracked item' USING ERRCODE = 'ST077';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.reservations r ON r.variant_id = c.variant_id AND r.status = 'active'
    ) THEN
      RAISE EXCEPTION 'An item with an active reservation cannot be corrected at the till' USING ERRCODE = 'ST078';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.product_variants pv ON pv.id = c.variant_id
      WHERE c.counted IS NULL OR c.counted <= pv.on_hand
         OR c.counted > (SELECT sum((x->>'quantity')::integer) FROM jsonb_array_elements(p_sale->'lines') x
                         WHERE (x->>'variant_id')::uuid = c.variant_id)
    ) THEN
      RAISE EXCEPTION 'A till correction must be above on hand and at most the cart quantity' USING ERRCODE = 'ST077';
    END IF;
  END IF;
  -- Line discounts: the till sends what was typed (discount_type, discount_value); the amount is worked out here, from
  -- the whole line, rounded half up to 1 qəpik. A line without one gets 0. ST096: not a usable discount.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l
    WHERE (l->>'discount_type' IS NOT NULL OR l->>'discount_value' IS NOT NULL)
      AND NOT COALESCE(CASE
        WHEN jsonb_typeof(l->'discount_value') IS DISTINCT FROM 'number' THEN false
        WHEN (l->>'discount_value')::numeric <= 0
          OR (l->>'discount_value')::numeric <> round((l->>'discount_value')::numeric, 2) THEN false
        WHEN l->>'discount_type' = 'percent' THEN (l->>'discount_value')::numeric <= 100
        WHEN l->>'discount_type' = 'amount' THEN
          (l->>'discount_value')::numeric <= (l->>'charged_unit_price')::numeric * (l->>'quantity')::integer
      END, false)
  ) THEN
    RAISE EXCEPTION 'A line discount is a percent up to 100 or an amount up to the line, with at most two decimals'
      USING ERRCODE = 'ST096';
  END IF;
  -- Rules §5: a gift box takes no discount on top, whoever sells it.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l
    JOIN public.product_variants pv ON pv.id = (l->>'variant_id')::uuid
    JOIN public.products p ON p.id = pv.product_id AND p.kind = 'bundle'
    WHERE l->>'discount_type' IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A gift box takes no line discount' USING ERRCODE = 'ST097';
  END IF;
  p_sale := jsonb_set(p_sale, '{lines}', (
    SELECT jsonb_agg(l || jsonb_build_object('line_discount', CASE l->>'discount_type'
        WHEN 'percent' THEN round((l->>'charged_unit_price')::numeric * (l->>'quantity')::integer
                                  * (l->>'discount_value')::numeric / 100, 2)
        WHEN 'amount' THEN (l->>'discount_value')::numeric
        ELSE 0 END) ORDER BY o)
    FROM jsonb_array_elements(p_sale->'lines') WITH ORDINALITY AS e(l, o)));
  -- With a line discount in the sale, prices less every discount must give the net lines and the total. Otherwise a
  -- net total lower than the discounts it names would pass the seller's limit unseen.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l WHERE l->>'discount_type' IS NOT NULL)
     AND (EXISTS (
            SELECT 1 FROM jsonb_to_recordset(p_sale->'lines') AS l(
              quantity integer, charged_unit_price numeric, line_discount numeric, net_line_total numeric)
            WHERE l.net_line_total > l.quantity * l.charged_unit_price - l.line_discount)
          OR (SELECT sum(l.quantity * l.charged_unit_price - l.line_discount)
              FROM jsonb_to_recordset(p_sale->'lines') AS l(
                quantity integer, charged_unit_price numeric, line_discount numeric))
             - COALESCE((p_sale->>'bundle_discount')::numeric, 0) - COALESCE((p_sale->>'owner_discount')::numeric, 0)
             <> v_total) THEN
    RAISE EXCEPTION 'Prices less discounts do not give the sale total %', v_total USING ERRCODE = 'ST023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l WHERE (l->>'net_line_total')::numeric < 0)
     OR (SELECT sum((l->>'net_line_total')::numeric) FROM jsonb_array_elements(p_sale->'lines') l) <> v_total THEN
    RAISE EXCEPTION 'Line totals do not sum to the sale total %', v_total USING ERRCODE = 'ST023';
  END IF;
  -- S6: payment legs (ST084). Without payments, the old single method pays the whole total.
  v_payments := CASE WHEN jsonb_typeof(p_sale->'payments') = 'array' THEN p_sale->'payments'
    ELSE jsonb_build_array(jsonb_build_object('method', p_sale->>'payment_method', 'amount', v_total)) END;
  IF jsonb_array_length(v_payments) = 0
     OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_payments) e
       WHERE jsonb_typeof(e) <> 'object'
          OR COALESCE(e->>'method', '') NOT IN ('cash', 'card', 'card_to_card', 'debt')
          OR jsonb_typeof(e->'amount') IS DISTINCT FROM 'number'
          OR (e->>'amount')::numeric < 0
          OR (e->>'amount')::numeric <> round((e->>'amount')::numeric, 2)
          OR (v_total > 0 AND (e->>'amount')::numeric = 0))
     OR (SELECT count(DISTINCT e->>'method') <> count(*) FROM jsonb_array_elements(v_payments) e)
     OR (v_total = 0 AND jsonb_array_length(v_payments) <> 1)
     OR (SELECT sum((e->>'amount')::numeric) FROM jsonb_array_elements(v_payments) e) <> v_total THEN
    RAISE EXCEPTION 'Payments must be cash, card, card_to_card or debt, each once, summing to the total %', v_total
      USING ERRCODE = 'ST084';
  END IF;
  v_header_method := CASE WHEN jsonb_array_length(v_payments) = 1 THEN v_payments->0->>'method' ELSE 'split' END;
  SELECT COALESCE(sum((e->>'amount')::numeric), 0) INTO v_debt
  FROM jsonb_array_elements(v_payments) e WHERE e->>'method' = 'debt';
  -- S6: the till customer must be the store's; a debt leg needs one (ST085).
  IF NULLIF(p_sale->>'customer_id', '') IS NOT NULL THEN
    IF (p_sale->>'customer_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Till customer not found' USING ERRCODE = 'ST085';
    END IF;
    v_customer := (p_sale->>'customer_id')::uuid;
    PERFORM public.assert_row_in_store('counter_customers', v_customer);
    IF NOT EXISTS (SELECT 1 FROM public.counter_customers c WHERE c.id = v_customer AND c.store_id = v_store) THEN
      RAISE EXCEPTION 'Till customer not found: %', v_customer USING ERRCODE = 'ST085';
    END IF;
  END IF;
  IF v_debt > 0 AND v_customer IS NULL THEN
    RAISE EXCEPTION 'A debt sale needs the customer''s name and phone' USING ERRCODE = 'ST085';
  END IF;
  v_override := public.has_permission(p_session_user, 'discounts.override');
  v_settings := public.counter_settings_effective(v_store);
  v_has_zero := v_total <= 0 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_sale->'lines') AS l(
      quantity integer, charged_unit_price numeric, line_discount numeric)
    WHERE l.quantity * l.charged_unit_price - l.line_discount <= 0
  );
  IF v_has_zero THEN
    IF NOT v_override THEN
      RAISE EXCEPTION 'A seller cannot ring up a 0.00 AZN sale or line' USING ERRCODE = 'ST093';
    END IF;
    IF NOT v_settings.allow_zero_price_sale THEN
      RAISE EXCEPTION 'Zero-price counter sales are turned off in store settings' USING ERRCODE = 'ST094';
    END IF;
    IF NULLIF(trim(COALESCE(p_sale->>'note', '')), '') IS NULL THEN
      RAISE EXCEPTION 'A reason note is required for a 0.00 AZN sale' USING ERRCODE = 'ST095';
    END IF;
  END IF;
  -- S6: a seller's limits (rules §2, §5). The owner has none outside the zero-price guard above.
  IF NOT v_override THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(p_sale->'lines') AS l(variant_id uuid, charged_unit_price numeric)
      JOIN public.product_variants pv ON pv.id = l.variant_id
      WHERE l.charged_unit_price > pv.price
        AND (NOT v_settings.allow_above_list
             OR (v_settings.above_list_max_pct IS NOT NULL
                 AND l.charged_unit_price > round(pv.price * (1 + v_settings.above_list_max_pct / 100), 2)))
    ) THEN
      RAISE EXCEPTION 'A seller may not sell above the standard price beyond the store''s setting' USING ERRCODE = 'ST083';
    END IF;
    SELECT sum(l.quantity * pv.price),
           sum(l.quantity * GREATEST(pv.price - l.charged_unit_price, 0) + l.line_discount),
           sum(l.quantity * COALESCE(vc.avg_cost, vc.cost_price, 0))
    INTO v_list_total, v_cuts, v_cost
    FROM jsonb_to_recordset(p_sale->'lines') AS l(
      variant_id uuid, quantity integer, charged_unit_price numeric, line_discount numeric)
    JOIN public.product_variants pv ON pv.id = l.variant_id
    LEFT JOIN public.variant_costs vc ON vc.variant_id = l.variant_id;
    v_cuts := v_cuts + COALESCE((p_sale->>'owner_discount')::numeric, 0);
    IF v_cuts > round(v_list_total * v_settings.discount_limit_pct / 100, 2) THEN
      v_reasons := array_append(v_reasons, 'discount_limit');
    END IF;
    IF v_total < round(v_cost, 2) THEN
      v_reasons := array_append(v_reasons, 'below_cost');
    END IF;
  END IF;
  -- S6: debt checks under the store's debt lock, taken after the variant locks (lock order above).
  IF v_debt > 0 THEN
    PERFORM public.counter_debt_lock(v_store);
    SELECT d.balance, d.effective_limit, d.overdue INTO v_debt_row
    FROM public.counter_customer_debts(v_store, v_customer) d;
    -- A limit of 0 turns debt off for this customer, for the owner too (rules §5, Ilkin 2026-12-13): ST091.
    IF v_debt_row.effective_limit = 0 THEN
      RAISE EXCEPTION 'Debt is turned off for this customer (limit 0)' USING ERRCODE = 'ST091';
    END IF;
    IF NOT v_override THEN
      IF v_debt_row.balance + v_debt > v_debt_row.effective_limit THEN
        v_reasons := array_append(v_reasons, 'debt_limit');
      END IF;
      IF v_debt_row.overdue THEN
        v_reasons := array_append(v_reasons, 'debt_overdue');
      END IF;
      IF v_settings.debt_cap_enabled
         AND public.counter_store_open_debt(v_store) + v_debt > v_settings.debt_cap_amount THEN
        v_reasons := array_append(v_reasons, 'debt_cap');
      END IF;
    END IF;
  END IF;
  INSERT INTO public.counter_sales (
    id, payload_hash, sold_at, posting_date, payment_method, bundle_discount, owner_discount,
    total_amount, displayed_total, total_mismatch, note, cashier_id, posted_by, status, customer_id, approval_reasons
  ) VALUES (
    v_id, p_payload_hash, (p_sale->>'sold_at')::timestamptz, v_posting, v_header_method,
    COALESCE((p_sale->>'bundle_discount')::numeric, 0), COALESCE((p_sale->>'owner_discount')::numeric, 0),
    v_total, (p_sale->>'displayed_total')::numeric, (p_sale->>'displayed_total')::numeric <> v_total,
    NULLIF(trim(p_sale->>'note'), ''), p_session_user, p_session_user, 'posted', v_customer,
    NULLIF(v_reasons, ARRAY[]::text[])
  )
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  INSERT INTO public.counter_sale_payments (sale_id, method, amount, created_at)
  SELECT v_id, e->>'method', (e->>'amount')::numeric, v_posting
  FROM jsonb_array_elements(v_payments) e
  ORDER BY e->>'method';
  INSERT INTO public.counter_sale_lines (
    sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, bundle_id,
    net_line_total, price_mismatch, reservation_override, discount_type, discount_value, line_discount
  )
  SELECT
    v_id, l.line_no, l.variant_id, l.quantity, pv.price, l.charged_unit_price, l.bundle_id,
    l.net_line_total,
    l.charged_unit_price <> pv.price,
    COALESCE(r.reserved, 0) > 0 AND pv.on_hand - COALESCE(r.reserved, 0) - s.sale_qty < 0,
    l.discount_type, l.discount_value, l.line_discount
  FROM jsonb_to_recordset(p_sale->'lines') AS l(
    line_no integer, variant_id uuid, quantity integer, charged_unit_price numeric,
    bundle_id uuid, net_line_total numeric, discount_type text, discount_value numeric, line_discount numeric)
  JOIN public.product_variants pv ON pv.id = l.variant_id
  JOIN (
    SELECT (x->>'variant_id')::uuid AS variant_id, sum((x->>'quantity')::integer) AS sale_qty
    FROM jsonb_array_elements(p_sale->'lines') x GROUP BY 1
  ) s ON s.variant_id = l.variant_id
  LEFT JOIN (
    SELECT variant_id, sum(quantity) AS reserved FROM public.reservations
    WHERE status = 'active'
    GROUP BY variant_id
  ) r ON r.variant_id = l.variant_id;
  -- S6: a seller's sale that needs the owner's approval waits: no movement and no debt until approved. A till count
  -- the seller typed is what the shelf held now, so it is written as a correction right away (audit m1); otherwise
  -- the approval would sell from the old figure and could fail with ST001.
  IF cardinality(v_reasons) > 0 THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'approval' WHERE id = v_id;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id, note
    )
    SELECT c.variant_id, c.counted - pv.on_hand, 'stocktake_correction', 'counter_sale', v_id::text, v_id, v_posting,
           p_session_user, 'Till correction'
    FROM jsonb_to_recordset(COALESCE(v_corrections, '[]'::jsonb)) AS c(variant_id uuid, counted integer)
    JOIN public.product_variants pv ON pv.id = c.variant_id
    ORDER BY c.variant_id;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
  END IF;
  -- The correction and the sale share one savepoint: a sale still short parks needs_owner and keeps no correction.
  BEGIN
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id, note
    )
    SELECT c.variant_id, c.counted - pv.on_hand, 'stocktake_correction', 'counter_sale', v_id::text, v_id, v_posting,
           p_session_user, 'Till correction'
    FROM jsonb_to_recordset(COALESCE(v_corrections, '[]'::jsonb)) AS c(variant_id uuid, counted integer)
    JOIN public.product_variants pv ON pv.id = c.variant_id
    ORDER BY c.variant_id;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
    )
    SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', v_id::text, v_id, v_posting, p_session_user
    FROM public.counter_sale_lines csl
    JOIN public.product_variants pv ON pv.id = csl.variant_id
    WHERE csl.sale_id = v_id AND pv.track_stock = true
    ORDER BY csl.variant_id, csl.line_no;
  EXCEPTION WHEN SQLSTATE 'ST001' THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'on_hand' WHERE id = v_id;
  END;
  RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;
COMMENT ON FUNCTION public.post_counter_sale(jsonb, text, uuid) IS 'perm:counter.manage';
