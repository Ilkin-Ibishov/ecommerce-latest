-- #539 F3 (rbac-v1.md §9.3, §10.2, §4.3, Appendix B rows 35, 44, 54, 66; S29, S41, S43): the till checks
-- permissions. A sale needs counter.manage; the seller limits (ST093 0.00 line, ST083 above list, discount, below
-- cost and debt reasons -> needs_owner) apply unless the cashier holds discounts.override. Approving a held sale
-- (post_pending_counter_sale) needs discounts.override; a void needs refunds.approve, except the seller's own
-- sale waiting for approval, withdrawn with counter.manage. A debt repayment needs counter.manage, a write-off
-- money.out, a reversal money.out (RB001 instead of ST089 for the role). The gift box line check (ST137) is lifted
-- by discounts.override of the sale's poster.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110300_rbac_counter_sale_functions.down.sql

-- post_counter_sale: source 20261218110700_s6_post_counter_sale_zero_guard.sql.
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
    SELECT 1 FROM jsonb_to_recordset(p_sale->'lines') AS l(charged_unit_price numeric)
    WHERE l.charged_unit_price <= 0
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
           sum(l.quantity * GREATEST(pv.price - l.charged_unit_price, 0)),
           sum(l.quantity * COALESCE(vc.avg_cost, vc.cost_price, 0))
    INTO v_list_total, v_cuts, v_cost
    FROM jsonb_to_recordset(p_sale->'lines') AS l(variant_id uuid, quantity integer, charged_unit_price numeric)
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
    net_line_total, price_mismatch, reservation_override
  )
  SELECT
    v_id, l.line_no, l.variant_id, l.quantity, pv.price, l.charged_unit_price, l.bundle_id,
    l.net_line_total,
    l.charged_unit_price <> pv.price,
    COALESCE(r.reserved, 0) > 0 AND pv.on_hand - COALESCE(r.reserved, 0) - s.sale_qty < 0
  FROM jsonb_to_recordset(p_sale->'lines') AS l(
    line_no integer, variant_id uuid, quantity integer, charged_unit_price numeric,
    bundle_id uuid, net_line_total numeric)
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

-- post_pending_counter_sale: source 20261214160700_s6_pending_and_void_debt.sql.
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
BEGIN
  -- Stock audit AR-18: the sale must belong to the caller's store.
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
  -- S6 (audit M3): a held debt sale takes the debt lock after the variant locks, like post_counter_sale, and a limit
  -- of 0 that applies now refuses it, the owner's approval too (rules §5): ST091.
  IF EXISTS (SELECT 1 FROM public.counter_sale_payments p WHERE p.sale_id = p_id AND p.method = 'debt') THEN
    PERFORM public.counter_debt_lock(public.default_store_id());
    IF EXISTS (
      SELECT 1 FROM public.counter_sales cs
      JOIN public.counter_customer_debts(public.default_store_id(), cs.customer_id) d ON true
      WHERE cs.id = p_id AND d.effective_limit = 0
    ) THEN
      RAISE EXCEPTION 'Debt is turned off for this customer (limit 0)' USING ERRCODE = 'ST091';
    END IF;
  END IF;
  -- #316 (Ilkin 2026-12-13): a sale parked because stock was short takes its cost now, at approval,
  -- so goods received in between are what it costs. The engine then books the movement at that cost.
  -- S6: a sale held for the owner's approval takes its cost at approval the same way.
  IF v_reason IN ('on_hand', 'approval') THEN
    PERFORM set_config('inventory.reprice_parked_sale', p_id::text, true);
    UPDATE public.counter_sale_line_costs c
    SET unit_cost = COALESCE(vc.avg_cost, vc.cost_price)
    FROM public.counter_sale_lines l
    JOIN public.variant_costs vc ON vc.variant_id = l.variant_id
    WHERE c.sale_id = p_id AND l.sale_id = c.sale_id AND l.line_no = c.line_no;
    PERFORM set_config('inventory.reprice_parked_sale', '', true);
  END IF;
  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
  )
  -- Rules §3: every movement takes the time it is posted; the approval posts the stock now (S4 audit finding 4).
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

-- void_counter_sale: source 20261216110400_s11_void_debt_loss.sql.
CREATE OR REPLACE FUNCTION public.void_counter_sale(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_resolved timestamptz;
  v_customer uuid;
  v_debt numeric(12,2);
  v_balance numeric(12,2);
BEGIN
  -- Lock order (design note S4): 1. the sale row; 2. its variants by id, before the reversing movements;
  -- 3. cost rows only after, through the movement trigger.
  -- Stock audit AR-18: the sale must belong to the caller's store.
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A void needs a reason' USING ERRCODE = 'ST026';
  END IF;
  SELECT status, posting_date, resolved_at INTO v_status, v_posting, v_resolved
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  -- #539 (§10.2): a void needs refunds.approve; the seller's own sale waiting for approval is withdrawn through
  -- withdraw_counter_sale, which calls this function as that seller.
  IF NOT public.has_permission(p_session_user, 'refunds.approve') AND NOT EXISTS (
       SELECT 1 FROM public.counter_sales cs
       WHERE cs.id = p_id AND cs.cashier_id = p_session_user AND cs.status = 'needs_owner'
         AND cs.needs_owner_reason = 'approval') THEN
    PERFORM public.require_permission(p_session_user, ARRAY['refunds.approve']);
  END IF;
  IF v_status = 'voided' THEN
    RAISE EXCEPTION 'Counter sale % is already voided', p_id USING ERRCODE = 'ST022';
  END IF;
  -- S11: a sale with a return (posted or waiting) is undone by its returns, never voided (rules §5).
  IF EXISTS (SELECT 1 FROM public.customer_returns r
             WHERE r.sale_id = p_id AND r.status IN ('posted', 'needs_owner')) THEN
    RAISE EXCEPTION 'Counter sale % has a return; it can no longer be voided', p_id USING ERRCODE = 'ST169';
  END IF;
  -- Rule §5: a posted sale is voided only on the Asia/Baku day it was posted; after that it is undone by a return.
  -- A sale held for the owner moved no stock and may be voided on any day. A held sale the owner approved was
  -- posted on the day of the approval (resolved_at), when its stock and cost took effect (S4 audit finding 4).
  IF v_status = 'posted'
     AND (COALESCE(v_resolved, v_posting) AT TIME ZONE 'Asia/Baku')::date <> (now() AT TIME ZONE 'Asia/Baku')::date THEN
    RAISE EXCEPTION 'Counter sale % was posted on an earlier day; it can no longer be voided', p_id
      USING ERRCODE = 'ST079';
  END IF;
  IF v_status = 'posted' THEN
    PERFORM 1 FROM public.product_variants pv
    WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
    ORDER BY pv.id
    FOR UPDATE;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id,
      correlation_id, posting_date, actor_id, note
    )
    SELECT sm.variant_id, -sm.quantity_delta, 'counter_sale', 'counter_sale', sm.reference_id,
           sm.transaction_id, sm.id, sm.posting_date, p_session_user, 'void'
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = p_id AND sm.reference_type = 'counter_sale' AND sm.quantity_delta < 0
      AND pv.track_stock = true
    ORDER BY sm.variant_id, sm.created_at, sm.id;
    UPDATE public.counter_sale_lines l
    SET posted_after_count = EXISTS (
      SELECT 1 FROM public.stocktake_line_snapshots s
      JOIN public.stocktake_lines sl ON sl.id = s.line_id
      JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
      WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
    WHERE l.sale_id = p_id;
    -- S6: the debt leg leaves the customer's debt; repayments may not end up above the debt (ST087).
    SELECT cs.customer_id, p.amount INTO v_customer, v_debt
    FROM public.counter_sales cs
    JOIN public.counter_sale_payments p ON p.sale_id = cs.id AND p.method = 'debt'
    WHERE cs.id = p_id;
    IF v_debt IS NOT NULL AND v_customer IS NOT NULL THEN
      PERFORM public.counter_debt_lock(public.default_store_id());
      SELECT d.balance INTO v_balance FROM public.counter_customer_debts(public.default_store_id(), v_customer) d;
      IF COALESCE(v_balance, 0) - v_debt < 0 THEN
        RAISE EXCEPTION 'Voiding sale % would leave the customer''s repayments above their debt', p_id
          USING ERRCODE = 'ST087';
      END IF;
    END IF;
  END IF;
  UPDATE public.counter_sales
  SET status = 'voided', voided_by = p_session_user, voided_at = now(), void_reason = trim(p_reason)
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;
COMMENT ON FUNCTION public.void_counter_sale(uuid, text, uuid) IS 'perm:refunds.approve';

-- withdraw_counter_sale: source 20261214160900_s6_withdraw_counter_sale.sql.
CREATE OR REPLACE FUNCTION public.withdraw_counter_sale(p_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_reason text;
  v_cashier uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  PERFORM public.require_permission(p_session_user, ARRAY['counter.manage']);
  SELECT status, needs_owner_reason, cashier_id INTO v_status, v_reason, v_cashier
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_cashier IS DISTINCT FROM p_session_user THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' OR v_reason IS DISTINCT FROM 'approval' THEN
    RAISE EXCEPTION 'Counter sale % is no longer waiting for approval', p_id USING ERRCODE = 'ST025';
  END IF;
  RETURN public.void_counter_sale(p_id, 'withdrawn by the seller', p_session_user);
END;
$function$;
COMMENT ON FUNCTION public.withdraw_counter_sale(uuid, uuid) IS 'perm:counter.manage';

-- record_counter_debt_entry: source 20261215150500_s7_debt_entry_client_key.sql.
CREATE OR REPLACE FUNCTION public.record_counter_debt_entry(p_customer_id uuid, p_kind text, p_amount numeric, p_method text, p_reason text, p_session_user uuid, p_client_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_role text;
  v_balance numeric;
  v_id uuid;
  v_prev public.counter_debt_entries%ROWTYPE;
BEGIN
  PERFORM public.assert_row_in_store('counter_customers', p_customer_id);
  SELECT c.store_id INTO v_store FROM public.counter_customers c WHERE c.id = p_customer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Till customer not found: %', p_customer_id USING ERRCODE = 'ST085';
  END IF;
  -- #539: a repayment needs counter.manage, a write-off money.out (§4.2).
  v_role := public.require_permission(p_session_user,
    CASE WHEN p_kind = 'write_off' THEN ARRAY['money.out'] ELSE ARRAY['counter.manage'] END);
  IF p_kind = 'write_off' AND COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A write-off needs a reason' USING ERRCODE = 'ST090';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST086';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  -- The same tap sent twice (a lost reply, a retry) records one entry: the second call returns the first one.
  IF p_client_key IS NOT NULL THEN
    SELECT e.* INTO v_prev FROM public.counter_debt_entries e WHERE e.store_id = v_store AND e.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.customer_id <> p_customer_id OR v_prev.kind <> p_kind OR v_prev.amount <> p_amount
         OR v_prev.method IS DISTINCT FROM (CASE WHEN p_kind = 'repayment' THEN p_method END) THEN
        RAISE EXCEPTION 'This request key was used for another entry' USING ERRCODE = 'ST086';
      END IF;
      RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_prev.id, 'replayed', true)
              FROM public.counter_customer_debts(v_store, p_customer_id) d);
    END IF;
  END IF;
  SELECT d.balance INTO v_balance FROM public.counter_customer_debts(v_store, p_customer_id) d;
  IF p_amount > COALESCE(v_balance, 0) THEN
    RAISE EXCEPTION 'The amount % is more than the balance %', p_amount, COALESCE(v_balance, 0) USING ERRCODE = 'ST086';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, method, reason, actor_id, client_key)
  VALUES (v_store, p_customer_id, p_kind, p_amount,
          CASE WHEN p_kind = 'repayment' THEN p_method END,
          NULLIF(trim(p_reason), ''),
          p_session_user, p_client_key)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, p_customer_id) d);
END;
$function$;
COMMENT ON FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid, uuid) IS 'perm:counter.manage|money.out';

-- reverse_counter_debt_entry: source 20261216110400_s11_void_debt_loss.sql.
CREATE OR REPLACE FUNCTION public.reverse_counter_debt_entry(p_entry_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_entry public.counter_debt_entries%ROWTYPE;
  v_role text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_debt_entries', p_entry_id);
  v_store := public.default_store_id();
  v_role := public.require_permission(p_session_user, ARRAY['money.out']);
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reversal needs a reason' USING ERRCODE = 'ST090';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  SELECT e.* INTO v_entry FROM public.counter_debt_entries e WHERE e.id = p_entry_id AND e.store_id = v_store;
  IF NOT FOUND OR v_entry.kind IN ('reversal', 'return')
     OR EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, reverses_entry_id, actor_id)
  VALUES (v_store, v_entry.customer_id, 'reversal', v_entry.amount, trim(p_reason), p_entry_id, p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, v_entry.customer_id) d);
END;
$function$;
COMMENT ON FUNCTION public.reverse_counter_debt_entry(uuid, text, uuid) IS 'perm:money.out';

-- trg_counter_box_line_check: source 20261215131100_s13_till_box_checks.sql.
CREATE OR REPLACE FUNCTION public.trg_counter_box_line_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_on_hand numeric;
  v_sold numeric;
  v_poster uuid;
  v_hash text;
BEGIN
  SELECT pv.on_hand INTO v_on_hand
  FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = NEW.variant_id AND p.kind = 'bundle';
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(sum(l.quantity), 0) INTO v_sold
  FROM public.counter_sale_lines l WHERE l.sale_id = NEW.sale_id AND l.variant_id = NEW.variant_id;
  IF v_sold > v_on_hand THEN
    RAISE EXCEPTION 'Only % prepared boxes in stock', GREATEST(v_on_hand, 0) USING ERRCODE = 'ST136';
  END IF;
  SELECT u.id, cs.payload_hash INTO v_poster, v_hash
  FROM public.counter_sales cs JOIN public.users u ON u.id = cs.posted_by
  WHERE cs.id = NEW.sale_id;
  IF NOT public.has_permission(v_poster, 'discounts.override') AND v_hash NOT LIKE 'reservation:%'
     AND (NEW.charged_unit_price < NEW.list_unit_price OR NEW.net_line_total < NEW.list_unit_price * NEW.quantity) THEN
    RAISE EXCEPTION 'A seller cannot sell a gift box below its price' USING ERRCODE = 'ST137';
  END IF;
  RETURN NULL;
END;
$function$;
COMMENT ON FUNCTION public.trg_counter_box_line_check() IS 'perm:discounts.override';
