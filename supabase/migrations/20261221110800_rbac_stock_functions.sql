-- #539 F3 (rbac-v1.md §9.3, §4.3, Appendix B rows 18, 56, 70; S41, S43): cancelling a confirmed receipt needs
-- stock.adjust (RB001 instead of ST076); correcting a cost needs products.manage and money.view (RB001 instead of
-- 42501); a hold of a gift box below its price (ST137) is lifted by discounts.override of the hold's creator.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110800_rbac_stock_functions.down.sql

-- reverse_goods_receipt: source 20261214150700_reverse_goods_receipt_keeps_held_units.sql.
CREATE OR REPLACE FUNCTION public.reverse_goods_receipt(p_receipt_id uuid, p_actor_id uuid, p_reason text DEFAULT 'Clerical error correction'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_receipt record;
  v_rev_tx_id uuid := gen_random_uuid();
  v_short text;
BEGIN
  -- Stock audit AR-18: the receipt must belong to the caller's store.
  PERFORM public.assert_row_in_store('goods_receipts', p_receipt_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required to attribute movements' USING ERRCODE = 'ST007';
  END IF;

  SELECT * INTO v_receipt
  FROM public.goods_receipts
  WHERE id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;

  -- S3 open item 15, #539: cancelling a confirmed receipt needs stock.adjust (rules §3); the API route checks it too.
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.adjust']);

  IF v_receipt.status <> 'posted' THEN
    RAISE EXCEPTION 'Only posted receipts can be reversed; receipt is %', v_receipt.status
      USING ERRCODE = 'ST006';
  END IF;

  -- S4 lock order, step 2 (S3 open item 16): lock every variant of the receipt by id before reading on hand and the
  -- outs, so a till sale of the same goods either commits first (and the Cin7 check below sees its out) or waits
  -- until the cancel is done.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT sm.variant_id FROM public.stock_movements sm WHERE sm.transaction_id = v_receipt.transaction_id)
  ORDER BY pv.id
  FOR UPDATE;

  -- S3 / rules §3: refuse while any item is short, and name every short item at once. Units that active holds
  -- (online orders, deposits) keep are not free to go back: on hand after the cancel must still cover them (S4 audit
  -- finding 8). The holds are read, not locked: a new hold needs available stock, which it reads under the variant
  -- lock taken above, so it waits for this cancel.
  SELECT string_agg(
           format('%s (SKU: %s): %s on hand, %s held, %s received', s.variant_id, COALESCE(s.sku, 'N/A'), s.on_hand,
                  s.held, s.received_qty),
           '; ' ORDER BY s.sku, s.variant_id)
  INTO v_short
  FROM (
    SELECT sm.variant_id, pv.sku, SUM(sm.quantity_delta) AS received_qty, pv.on_hand,
      COALESCE((SELECT sum(r.quantity) FROM public.reservations r
                WHERE r.variant_id = sm.variant_id AND r.status = 'active'), 0) AS held
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = v_receipt.transaction_id
    GROUP BY sm.variant_id, pv.sku, pv.on_hand
  ) s
  WHERE s.on_hand - s.held < s.received_qty;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse receipt %: short items: %', v_receipt.receipt_number, v_short
      USING ERRCODE = 'ST008';
  END IF;

  -- S3 / rules §3 (Ilkin 2026-12-13, Cin7 rule): once any unit of an item on the receipt has gone out after it
  -- (a sale, write-off or count), the receipt is not cancelled; a wrong price is fixed with a cost correction.
  -- Two kinds of out do not count: another receipt's cancel (goods back to the supplier, not sold), and an out
  -- that was undone in full later, such as a voided till sale (its return row points to it by correlation_id).
  SELECT string_agg(format('%s (SKU: %s)', m.variant_id, COALESCE(m.sku, 'N/A')), '; ' ORDER BY m.sku, m.variant_id)
  INTO v_short
  FROM (
    SELECT DISTINCT rin.variant_id, pv.sku
    FROM (
      SELECT smc.variant_id, min(smc.seq) AS first_seq
      FROM public.stock_movement_costs smc
      JOIN public.stock_movements sm ON sm.id = smc.movement_id
      WHERE sm.transaction_id = v_receipt.transaction_id AND smc.quantity_delta > 0
      GROUP BY smc.variant_id
    ) rin
    JOIN public.product_variants pv ON pv.id = rin.variant_id
    JOIN public.stock_movement_costs later ON later.variant_id = rin.variant_id
      AND later.seq > rin.first_seq AND later.quantity_delta < 0
    JOIN public.stock_movements lm ON lm.id = later.movement_id
    WHERE NOT (lm.reason = 'return_to_supplier' AND lm.reference_type = 'goods_receipt_line')
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements undo
        WHERE undo.correlation_id = lm.id AND undo.variant_id = lm.variant_id
          AND undo.quantity_delta = -lm.quantity_delta
      )
  ) m;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse receipt %: goods already went out for: %. Correct the cost instead',
      v_receipt.receipt_number, v_short USING ERRCODE = 'ST063';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id,
    correlation_id
  )
  SELECT
    sm.variant_id,
    -sm.quantity_delta,
    'return_to_supplier'::stock_movement_reason,
    'goods_receipt_line',
    sm.reference_id,
    p_actor_id,
    'Reversal of receipt ' || v_receipt.receipt_number || ': ' || p_reason,
    now(),
    v_rev_tx_id,
    sm.transaction_id
  FROM public.stock_movements sm
  WHERE sm.transaction_id = v_receipt.transaction_id
  ORDER BY sm.variant_id, sm.id;


  UPDATE public.goods_receipts
  SET status = 'reversed',
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;
COMMENT ON FUNCTION public.reverse_goods_receipt(uuid, uuid, text) IS 'perm:stock.adjust';

-- correct_variant_cost: source 20261213210500_cost_correction_and_opening.sql.
CREATE OR REPLACE FUNCTION public.correct_variant_cost(p_variant_id uuid, p_new_cost numeric, p_note text, p_actor_id uuid, p_is_free boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_vc public.variant_costs%ROWTYPE;
  v_store uuid;
  v_track boolean;
  v_new numeric(12,4) := round(p_new_cost, 4);
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);
  -- Locks the variant the way a sale does, so a correction and a sale of the same variant run one after the other.
  SELECT pv.store_id, pv.track_stock INTO v_store, v_track
  FROM public.product_variants pv WHERE pv.id = p_variant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  PERFORM public.require_permission(p_actor_id, ARRAY['products.manage']);
  PERFORM public.require_permission(p_actor_id, ARRAY['money.view']);
  IF p_new_cost IS NULL THEN
    RAISE EXCEPTION 'A cost is required' USING ERRCODE = 'ST060';
  END IF;
  IF p_new_cost < 0 THEN
    RAISE EXCEPTION 'A cost cannot be negative' USING ERRCODE = 'ST018';
  END IF;
  IF p_new_cost = 0 AND v_track AND NOT COALESCE(p_is_free, false) THEN
    RAISE EXCEPTION 'Cost 0 needs the free tick' USING ERRCODE = 'ST061';
  END IF;
  IF p_note IS NULL OR length(btrim(p_note)) = 0 THEN
    RAISE EXCEPTION 'A correction needs a note' USING ERRCODE = 'ST018';
  END IF;

  INSERT INTO public.variant_costs (variant_id, store_id) VALUES (p_variant_id, v_store)
  ON CONFLICT (variant_id) DO NOTHING;
  SELECT * INTO v_vc FROM public.variant_costs WHERE variant_id = p_variant_id FOR UPDATE;

  INSERT INTO public.variant_cost_corrections (store_id, variant_id, old_cost, new_cost, note, actor_id)
  VALUES (v_store, p_variant_id, COALESCE(v_vc.avg_cost, v_vc.cost_price), v_new, btrim(p_note), p_actor_id);

  PERFORM set_config('inventory.cost_write', 'on', true);
  UPDATE public.variant_costs
  SET avg_cost = v_new,
      cost_price = round(v_new, 2),
      basis_qty = GREATEST(v_vc.running_qty, 0),
      has_unknown_cost_basis = false,
      cost_is_free = (v_new = 0 AND COALESCE(p_is_free, false)),
      updated_at = now()
  WHERE variant_id = p_variant_id;
  PERFORM set_config('inventory.cost_write', 'off', true);

  RETURN jsonb_build_object('variant_id', p_variant_id, 'old_cost', COALESCE(v_vc.avg_cost, v_vc.cost_price), 'new_cost', v_new);
END;
$function$;
COMMENT ON FUNCTION public.correct_variant_cost(uuid, numeric, text, uuid, boolean) IS 'perm:products.manage+money.view';

-- trg_reservation_box_price_check: source 20261215131200_s13_box_hold_price.sql.
CREATE OR REPLACE FUNCTION public.trg_reservation_box_price_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_price numeric;
BEGIN
  IF NEW.hold_type IN ('assembly', 'order_hold') THEN
    RETURN NEW;
  END IF;
  SELECT pv.price INTO v_price
  FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = NEW.variant_id AND p.kind = 'bundle';
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF NOT public.has_permission(NEW.created_by, 'discounts.override') AND NEW.agreed_price < v_price * NEW.quantity THEN
    RAISE EXCEPTION 'A seller cannot hold a gift box below its price' USING ERRCODE = 'ST137';
  END IF;
  RETURN NEW;
END;
$function$;
COMMENT ON FUNCTION public.trg_reservation_box_price_check() IS 'perm:discounts.override';
