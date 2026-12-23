-- #407 PR 4 (docs/design-notes/bank-commission-407.md §3-5, §8-9, §11): till card terminal selection (BR-9, BR-19,
-- §11 decision 1), installment legs (BR-10, BR-1a), customer markup (BR-11), stored commission snapshots (BR-12),
-- approval-time rate refresh, AZN-only installment_quote (BR-13), installment_max_months in counter_lookup (U2/U4),
-- and channel metadata in counter_sale_json.
-- Sources: post_counter_sale from 20261222090100_post_counter_sale_line_discount.sql;
--          post_pending_counter_sale from 20261221110300_rbac_counter_sale_functions.sql;
--          counter_sale_json from 20261214160800_s6_counter_sale_json.sql;
--          counter_lookup from 20261222110000_counter_lookup.sql.
-- Rollback: supabase/rollbacks/20261223100200_till_payment_channels.down.sql

ALTER TABLE public.counter_sales
  DROP CONSTRAINT counter_sales_payment_method_check,
  ADD CONSTRAINT counter_sales_payment_method_check
    CHECK (payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'other'::text, 'card_to_card'::text, 'debt'::text, 'split'::text, 'installment'::text]));

-- AZN-only quote for an installment plan so the till shows markup in AZN without exposing markup_pct (BR-13).
CREATE FUNCTION public.installment_quote(p_channel_id uuid, p_amount numeric, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_markup_pct numeric(5,2);
  v_pos_active boolean;
  v_markup numeric(12,2);
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.view', 'counter.manage']);
  IF p_amount IS NULL OR p_amount < 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Amount must be non-negative with at most two decimals' USING ERRCODE = 'ST084';
  END IF;
  SELECT pc.markup_pct, pos.active
  INTO v_markup_pct, v_pos_active
  FROM public.payment_channels pc
  JOIN public.payment_channels pos ON pos.store_id = pc.store_id AND pos.id = pc.pos_channel_id
  WHERE pc.store_id = v_store
    AND pc.id = p_channel_id
    AND pc.kind = 'installment'
    AND pc.active
    AND EXISTS (
      SELECT 1 FROM public.payment_channel_rates r
      WHERE r.store_id = v_store AND r.channel_id = pc.id
    );
  IF NOT FOUND OR NOT COALESCE(v_pos_active, false) THEN
    RAISE EXCEPTION 'Installment plan is not available' USING ERRCODE = 'ST208';
  END IF;
  v_markup := round(p_amount * v_markup_pct / 100, 2);
  RETURN jsonb_build_object(
    'channel_id', p_channel_id,
    'markup_amount', v_markup,
    'charged_amount', round(p_amount + v_markup, 2)
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.installment_quote(uuid, numeric, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.installment_quote(uuid, numeric, uuid) TO service_role;
COMMENT ON FUNCTION public.installment_quote(uuid, numeric, uuid) IS 'perm:counter.view|counter.manage';

CREATE OR REPLACE FUNCTION public.counter_sale_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', cs.id,
    'sale_number', cs.sale_number,
    'status', cs.status,
    'needs_owner_reason', cs.needs_owner_reason,
    'approval_reasons', to_jsonb(COALESCE(cs.approval_reasons, ARRAY[]::text[])),
    'customer_id', cs.customer_id,
    'total_amount', cs.total_amount,
    'total_mismatch', cs.total_mismatch,
    'payments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'method', p.method,
        'amount', p.amount,
        'channel_id', p.channel_id,
        'markup_amount', p.markup_amount,
        'channel_label', pc.label,
        'bank_name', pc.bank_name,
        'term_months', pc.term_months
      ) ORDER BY p.method)
      FROM public.counter_sale_payments p
      LEFT JOIN public.payment_channels pc ON pc.store_id = p.store_id AND pc.id = p.channel_id
      WHERE p.sale_id = cs.id), '[]'::jsonb),
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_no', l.line_no,
        'price_mismatch', l.price_mismatch,
        'reservation_override', l.reservation_override,
        'posted_after_count', l.posted_after_count) ORDER BY l.line_no)
      FROM public.counter_sale_lines l WHERE l.sale_id = cs.id), '[]'::jsonb))
  FROM public.counter_sales cs WHERE cs.id = p_id;
$function$;

CREATE OR REPLACE FUNCTION public.counter_lookup(p_query text DEFAULT NULL, p_product_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  c_from CONSTANT text := 'ƏəIİıŞşÇçÖöÜüĞğЁё';
  c_to   CONSTANT text := 'eeiiissccoouuggее';
  v_folded text;
  v_patterns text[];
  v_matched text := 'product';
  v_ids uuid[];
  v_packs numeric[];
  v_items jsonb;
BEGIN
  IF p_product_id IS NOT NULL THEN
    SELECT array_agg(v.id ORDER BY v.sort_order, v.id) INTO v_ids
    FROM public.product_variants v
    WHERE v.store_id = v_store AND v.product_id = p_product_id;
  ELSE
    v_matched := 'barcode';
    SELECT array_agg(b.variant_id ORDER BY pv.sort_order, pv.id), array_agg(b.pack_quantity ORDER BY pv.sort_order, pv.id)
    INTO v_ids, v_packs
    FROM public.variant_barcodes b
    JOIN public.product_variants pv ON pv.store_id = b.store_id AND pv.id = b.variant_id
    WHERE b.store_id = v_store AND b.barcode = p_query;

    IF v_ids IS NULL THEN
      v_matched := 'search';
      v_folded := lower(translate(p_query, c_from, c_to));
      SELECT array_agg('%' || w || '%') INTO v_patterns
      FROM regexp_split_to_table(regexp_replace(v_folded, '([\\%_])', '\\\1', 'g'), '\s+') w;
      SELECT array_agg(f.id ORDER BY f.rn) INTO v_ids
      FROM (
        SELECT v.id, row_number() OVER (ORDER BY (lower(translate(v.sku, c_from, c_to)) = v_folded) DESC NULLS LAST, m.title, v.product_id, v.sort_order, v.id) AS rn
        FROM public.product_variants v
        LEFT JOIN LATERAL (
          SELECT t.title FROM public.product_translations t
          WHERE t.store_id = v_store AND t.product_id = v.product_id
          ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1
        ) m ON true
        WHERE v.store_id = v_store
          AND (lower(translate(v.sku, c_from, c_to)) LIKE ALL (v_patterns)
            OR v.product_id IN (SELECT t.product_id FROM public.product_translations t
                                WHERE t.store_id = v_store AND lower(translate(t.title, c_from, c_to)) LIKE ALL (v_patterns)))
        ORDER BY rn LIMIT 20
      ) f;
    END IF;
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'variant_id', v.id,
      'product_id', v.product_id,
      'sku', v.sku,
      'title', COALESCE((SELECT t.title FROM public.product_translations t
                         WHERE t.store_id = v_store AND t.product_id = v.product_id
                         ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), v.sku, ''),
      'image', (SELECT i.url FROM public.product_images i
                WHERE i.store_id = v_store AND i.product_id = v.product_id
                ORDER BY i.sort_order, i.id LIMIT 1),
      'options', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', ot.name, 'value', ov.value)
                                            ORDER BY ot.sort_order, ot.id), '[]'::jsonb)
                  FROM public.variant_option_values vo
                  JOIN public.product_option_values ov ON ov.store_id = vo.store_id AND ov.id = vo.option_value_id
                  JOIN public.product_option_types ot ON ot.store_id = ov.store_id AND ot.id = ov.option_type_id
                  WHERE vo.store_id = v_store AND vo.variant_id = v.id),
      'price', v.price,
      'on_hand', v.on_hand,
      'available', a.available_quantity,
      'reserved_quantity', a.reserved_quantity,
      'pack_quantity', COALESCE(v_packs[x.n], 1),
      'installment_max_months', public.installment_limit_months(v.id),
      'box_parts', CASE WHEN p.kind = 'bundle' THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'title', COALESCE((SELECT t.title FROM public.product_translations t
                               WHERE t.store_id = v_store AND t.product_id = cv.product_id
                               ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), cv.sku, ''),
            'quantity', bp.quantity) ORDER BY bp.line_no), '[]'::jsonb)
        FROM public.bundle_parts bp
        JOIN public.product_variants cv ON cv.store_id = bp.store_id AND cv.id = bp.variant_id
        WHERE bp.store_id = v_store AND bp.box_product_id = v.product_id) END,
      'reservations', CASE WHEN a.available_quantity <= 0 THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', r.variant_id, 'reservation_number', r.reservation_number,
            'customer_name', COALESCE(r.customer_name, ''), 'quantity', r.quantity) ORDER BY r.created_at, r.id), '[]'::jsonb)
        FROM public.reservations r
        WHERE r.store_id = v_store AND r.variant_id = v.id AND r.status = 'active') ELSE '[]'::jsonb END
    ) ORDER BY x.n)
  INTO v_items
  FROM unnest(v_ids) WITH ORDINALITY x(id, n)
  JOIN public.product_variants v ON v.store_id = v_store AND v.id = x.id
  JOIN public.products p ON p.store_id = v_store AND p.id = v.product_id
  JOIN public.product_variant_availability a ON a.variant_id = v.id;

  RETURN jsonb_build_object('matched_by', v_matched, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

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
  v_final_total numeric(12,2);
  v_inserted integer;
  v_wanted integer;
  v_locked integer;
  v_corrections jsonb;
  v_store uuid := public.default_store_id();
  v_override boolean;
  v_payments jsonb;
  v_resolved_payments jsonb := '[]'::jsonb;
  v_pay jsonb;
  v_method text;
  v_amount numeric(12,2);
  v_charged numeric(12,2);
  v_channel_id uuid;
  v_ch_kind text;
  v_ch_active boolean;
  v_ch_term integer;
  v_ch_markup_pct numeric(5,2);
  v_pos_active boolean;
  v_rate_pct numeric(5,2);
  v_rate_fixed numeric(12,2);
  v_has_rate boolean;
  v_comm_est numeric(12,2);
  v_markup numeric(12,2) := 0;
  v_leg_markup numeric(12,2);
  v_eligible numeric(12,2);
  v_rated_pos_count integer;
  v_active_pos_count integer;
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

  -- S6 + #407 PR 4: payment legs (ST084). Principals must sum to v_total (goods before installment markup).
  v_payments := CASE WHEN jsonb_typeof(p_sale->'payments') = 'array' THEN p_sale->'payments'
    ELSE jsonb_build_array(jsonb_build_object('method', p_sale->>'payment_method', 'amount', v_total)) END;
  IF jsonb_array_length(v_payments) = 0
     OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_payments) e
       WHERE jsonb_typeof(e) <> 'object'
          OR COALESCE(e->>'method', '') NOT IN ('cash', 'card', 'card_to_card', 'debt', 'installment')
          OR jsonb_typeof(e->'amount') IS DISTINCT FROM 'number'
          OR (e->>'amount')::numeric < 0
          OR (e->>'amount')::numeric <> round((e->>'amount')::numeric, 2)
          OR (v_total > 0 AND (e->>'amount')::numeric = 0)
          OR ((e->>'method') NOT IN ('card', 'card_to_card', 'installment') AND NULLIF(e->>'channel_id', '') IS NOT NULL)
          OR ((e->>'method') = 'card_to_card' AND NULLIF(e->>'channel_id', '') IS NOT NULL))
     OR (SELECT count(DISTINCT e->>'method') <> count(*) FROM jsonb_array_elements(v_payments) e)
     OR (v_total = 0 AND jsonb_array_length(v_payments) <> 1)
     OR (SELECT sum((e->>'amount')::numeric) FROM jsonb_array_elements(v_payments) e) <> v_total THEN
    RAISE EXCEPTION 'Payments must be cash, card, installment, card_to_card or debt, each once, summing to the total %', v_total
      USING ERRCODE = 'ST084';
  END IF;

  -- Resolve payment channels & snapshot commission estimates (BR-9, BR-10, BR-11, BR-12, BR-19, §11 decision 1).
  FOR v_pay IN SELECT e FROM jsonb_array_elements(v_payments) AS t(e) ORDER BY e->>'method' LOOP
    v_method := v_pay->>'method';
    v_amount := (v_pay->>'amount')::numeric;
    v_channel_id := NULL;
    v_rate_pct := NULL;
    v_rate_fixed := NULL;
    v_comm_est := NULL;
    v_leg_markup := 0;
    v_charged := v_amount;

    IF v_method = 'card' THEN
      IF NULLIF(v_pay->>'channel_id', '') IS NOT NULL THEN
        IF (v_pay->>'channel_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RAISE EXCEPTION 'Card terminal not found' USING ERRCODE = 'ST208';
        END IF;
        v_channel_id := (v_pay->>'channel_id')::uuid;
        SELECT pc.kind, pc.active INTO v_ch_kind, v_ch_active
        FROM public.payment_channels pc
        WHERE pc.store_id = v_store AND pc.id = v_channel_id;
        IF NOT FOUND OR v_ch_kind <> 'pos' OR NOT v_ch_active THEN
          RAISE EXCEPTION 'Card terminal is inactive or not found' USING ERRCODE = 'ST208';
        END IF;
      ELSE
        SELECT
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.payment_channel_rates r WHERE r.store_id = v_store AND r.channel_id = pc.id))::integer,
          count(*)::integer
        INTO v_rated_pos_count, v_active_pos_count
        FROM public.payment_channels pc
        WHERE pc.store_id = v_store AND pc.kind = 'pos' AND pc.active;
        IF v_rated_pos_count = 1 THEN
          SELECT pc.id INTO v_channel_id
          FROM public.payment_channels pc
          WHERE pc.store_id = v_store AND pc.kind = 'pos' AND pc.active
            AND EXISTS (SELECT 1 FROM public.payment_channel_rates r WHERE r.store_id = v_store AND r.channel_id = pc.id)
          LIMIT 1;
        ELSIF v_rated_pos_count = 0 AND v_active_pos_count = 1 THEN
          SELECT pc.id INTO v_channel_id
          FROM public.payment_channels pc
          WHERE pc.store_id = v_store AND pc.kind = 'pos' AND pc.active
          LIMIT 1;
        ELSE
          RAISE EXCEPTION 'Pick a card terminal for this payment' USING ERRCODE = 'ST206';
        END IF;
      END IF;

      SELECT r.pct, r.fixed_fee INTO v_rate_pct, v_rate_fixed
      FROM public.payment_channel_rate(v_channel_id) r;
      v_has_rate := FOUND;
      IF v_has_rate THEN
        v_comm_est := CASE WHEN v_charged = 0 THEN 0 ELSE round(v_charged * v_rate_pct / 100 + v_rate_fixed, 2) END;
      ELSE
        -- §11 decision 1: only the store's sole active POS terminal may run without a rate.
        SELECT count(*)::integer INTO v_active_pos_count
        FROM public.payment_channels pc
        WHERE pc.store_id = v_store AND pc.kind = 'pos' AND pc.active;
        IF v_active_pos_count > 1 THEN
          RAISE EXCEPTION 'Card terminal has no commission rate set' USING ERRCODE = 'ST208';
        END IF;
        v_rate_pct := NULL;
        v_rate_fixed := NULL;
        v_comm_est := NULL;
      END IF;

    ELSIF v_method = 'installment' THEN
      IF NULLIF(v_pay->>'channel_id', '') IS NULL THEN
        RAISE EXCEPTION 'Pick an installment plan for this payment' USING ERRCODE = 'ST206';
      END IF;
      IF (v_pay->>'channel_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Installment plan not found' USING ERRCODE = 'ST208';
      END IF;
      v_channel_id := (v_pay->>'channel_id')::uuid;
      SELECT pc.kind, pc.active, pc.term_months, pc.markup_pct, pos.active
      INTO v_ch_kind, v_ch_active, v_ch_term, v_ch_markup_pct, v_pos_active
      FROM public.payment_channels pc
      LEFT JOIN public.payment_channels pos ON pos.store_id = pc.store_id AND pos.id = pc.pos_channel_id
      WHERE pc.store_id = v_store AND pc.id = v_channel_id;
      IF NOT FOUND OR v_ch_kind <> 'installment' OR NOT v_ch_active OR NOT COALESCE(v_pos_active, false) THEN
        RAISE EXCEPTION 'Installment plan is inactive or not found' USING ERRCODE = 'ST208';
      END IF;
      SELECT r.pct, r.fixed_fee INTO v_rate_pct, v_rate_fixed
      FROM public.payment_channel_rate(v_channel_id) r;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Installment plan has no commission rate set' USING ERRCODE = 'ST208';
      END IF;

      -- BR-10: eligible lines (limit >= plan term) must cover installment principal before markup.
      SELECT COALESCE(sum(l.net_line_total), 0) INTO v_eligible
      FROM jsonb_to_recordset(p_sale->'lines') AS l(variant_id uuid, net_line_total numeric)
      WHERE COALESCE(public.installment_limit_months(l.variant_id), 0) >= v_ch_term;
      IF v_amount > v_eligible THEN
        RAISE EXCEPTION 'Installment amount exceeds eligible cart lines for % months', v_ch_term USING ERRCODE = 'ST207';
      END IF;

      v_leg_markup := round(v_amount * v_ch_markup_pct / 100, 2);
      v_markup := v_markup + v_leg_markup;
      v_charged := round(v_amount + v_leg_markup, 2);
      v_comm_est := CASE WHEN v_charged = 0 THEN 0 ELSE round(v_charged * v_rate_pct / 100 + v_rate_fixed, 2) END;
    END IF;

    v_resolved_payments := v_resolved_payments || jsonb_build_array(jsonb_build_object(
      'method', v_method,
      'amount', v_charged,
      'channel_id', v_channel_id,
      'commission_pct', v_rate_pct,
      'commission_fixed', v_rate_fixed,
      'commission_est', v_comm_est,
      'markup_amount', v_leg_markup
    ));
  END LOOP;

  v_final_total := round(v_total + v_markup, 2);
  v_header_method := CASE WHEN jsonb_array_length(v_payments) = 1 THEN v_payments->0->>'method' ELSE 'split' END;
  SELECT COALESCE(sum((e->>'amount')::numeric), 0) INTO v_debt
  FROM jsonb_array_elements(v_payments) e WHERE e->>'method' = 'debt';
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
  IF v_debt > 0 THEN
    PERFORM public.counter_debt_lock(v_store);
    SELECT d.balance, d.effective_limit, d.overdue INTO v_debt_row
    FROM public.counter_customer_debts(v_store, v_customer) d;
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
    v_final_total, (p_sale->>'displayed_total')::numeric, (p_sale->>'displayed_total')::numeric <> v_final_total,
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
  INSERT INTO public.counter_sale_payments (
    sale_id, method, amount, created_at, channel_id, commission_pct, commission_fixed, commission_est, markup_amount
  )
  SELECT
    v_id,
    p.method,
    p.amount,
    v_posting,
    p.channel_id,
    p.commission_pct,
    p.commission_fixed,
    p.commission_est,
    p.markup_amount
  FROM jsonb_to_recordset(v_resolved_payments) AS p(
    method text, amount numeric, channel_id uuid, commission_pct numeric, commission_fixed numeric,
    commission_est numeric, markup_amount numeric
  )
  ORDER BY p.method;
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

-- Allow post_pending_counter_sale to refresh ONLY the commission snapshot columns on a needs_owner sale (§4).
-- All other updates (amount, method, channel_id, markup_amount, posted sales) and all deletes stay forbidden.
CREATE OR REPLACE FUNCTION public.trg_counter_sale_payments_immutable()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('satio.refresh_pending_commission', true) = NEW.sale_id::text
     AND NEW.sale_id = OLD.sale_id
     AND NEW.store_id = OLD.store_id
     AND NEW.method = OLD.method
     AND NEW.amount = OLD.amount
     AND NEW.created_at = OLD.created_at
     AND NEW.channel_id IS NOT DISTINCT FROM OLD.channel_id
     AND NEW.markup_amount = OLD.markup_amount
     AND EXISTS (
       SELECT 1 FROM public.counter_sales cs
       WHERE cs.id = NEW.sale_id AND cs.status = 'needs_owner'
     ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'counter_sale_payments is immutable: updates and deletes are forbidden' USING ERRCODE = '2BP01';
END;
$function$;

-- Re-reads channel commission rates when a held sale is approved and posted (§4: "the rate is read at posting").
CREATE OR REPLACE FUNCTION public.post_pending_counter_sale(p_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_reason text;
  v_store uuid := public.default_store_id();
BEGIN
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  PERFORM public.require_permission(p_session_user, ARRAY['discounts.override']);
  SELECT status, posting_date, needs_owner_reason INTO v_status, v_posting, v_reason
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Counter sale % is %; only needs_owner sales can be posted', p_id, v_status
      USING ERRCODE = 'ST025';
  END IF;
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
  ORDER BY pv.id
  FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.counter_sale_payments p WHERE p.sale_id = p_id AND p.method = 'debt') THEN
    PERFORM public.counter_debt_lock(v_store);
    IF EXISTS (
      SELECT 1 FROM public.counter_sales cs
      JOIN public.counter_customer_debts(v_store, cs.customer_id) d ON true
      WHERE cs.id = p_id AND d.effective_limit = 0
    ) THEN
      RAISE EXCEPTION 'Debt is turned off for this customer (limit 0)' USING ERRCODE = 'ST091';
    END IF;
  END IF;
  IF v_reason IN ('on_hand', 'approval') THEN
    PERFORM set_config('inventory.reprice_parked_sale', p_id::text, true);
    UPDATE public.counter_sale_line_costs c
    SET unit_cost = COALESCE(vc.avg_cost, vc.cost_price)
    FROM public.counter_sale_lines l
    JOIN public.variant_costs vc ON vc.variant_id = l.variant_id
    WHERE c.sale_id = p_id AND l.sale_id = c.sale_id AND l.line_no = c.line_no;
    PERFORM set_config('inventory.reprice_parked_sale', '', true);
  END IF;
  -- #407 PR 4: refresh stored commission snapshot at approval time from current payment_channel_rates.
  PERFORM set_config('satio.refresh_pending_commission', p_id::text, true);
  UPDATE public.counter_sale_payments p
  SET commission_pct = r.pct,
      commission_fixed = r.fixed_fee,
      commission_est = CASE
        WHEN r.pct IS NULL THEN NULL
        WHEN p.amount = 0 THEN 0
        ELSE round(p.amount * r.pct / 100 + r.fixed_fee, 2)
      END
  FROM (
    SELECT cp.sale_id, cp.method, rt.pct, rt.fixed_fee
    FROM public.counter_sale_payments cp
    LEFT JOIN LATERAL public.payment_channel_rate(cp.channel_id) rt ON true
    WHERE cp.sale_id = p_id AND cp.method IN ('card', 'installment') AND cp.channel_id IS NOT NULL
  ) r
  WHERE p.sale_id = r.sale_id AND p.method = r.method;
  PERFORM set_config('satio.refresh_pending_commission', '', true);

  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
  )
  SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', p_id::text, p_id, now(), p_session_user
  FROM public.counter_sale_lines csl
  JOIN public.product_variants pv ON pv.id = csl.variant_id
  WHERE csl.sale_id = p_id AND pv.track_stock = true
  ORDER BY csl.line_no;
  UPDATE public.counter_sale_lines l
  SET posted_after_count = EXISTS (
    SELECT 1 FROM public.stocktake_line_snapshots s
    JOIN public.stocktake_lines sl ON sl.id = s.line_id
    JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
    WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
  WHERE l.sale_id = p_id;
  UPDATE public.counter_sales
  SET status = 'posted', resolved_by = p_session_user, resolved_at = now()
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;
COMMENT ON FUNCTION public.post_pending_counter_sale(uuid, uuid) IS 'perm:discounts.override';
