-- A goods receipt draft: a product entered again at the same cost grows its line instead of making a second one.
-- goods_receipt_lines.entry_ids is added empty; existing rows are not rewritten and no trigger on them runs, so the
-- migration is the same on an empty database and on one with receipts. Lines that are already double stay double.
-- add_goods_receipt_line does in one transaction what the API did in two inserts and a delete:
--   * a line grows only for an entry with an id. The same id again changes nothing, so a request repeated after a lost
--     answer cannot raise a quantity unseen. Without an id every call makes a line, as before;
--   * p_match_cost is the caller's money.view. Without it a typed cost never joins: a joined line would tell a seller
--     that the cost they tried is the one on the line (rules §3, a seller never reads a cost).
-- It returns the line's cost. The API must drop it for a caller without money.view.
-- Rollback: supabase/rollbacks/20261223100000_receipt_line_entry.down.sql
ALTER TABLE public.goods_receipt_lines ADD COLUMN entry_ids uuid[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.goods_receipt_lines.entry_ids IS
  'Entries already added to this line, one id per scan or typed line. A repeated request with the same id changes nothing.';

CREATE FUNCTION public.add_goods_receipt_line(
  p_receipt_id uuid, p_variant_id uuid, p_quantity integer, p_unit_cost numeric DEFAULT NULL,
  p_sort_order integer DEFAULT 0, p_entry_id uuid DEFAULT NULL, p_match_cost boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_cost numeric(10,2) := p_unit_cost;
  v_status text;
  v_line public.goods_receipt_lines%ROWTYPE;
  v_before numeric;
  v_repeated boolean := false;
BEGIN
  -- One entry at a time per receipt: two screens cannot both miss the line the other one is making.
  SELECT r.status INTO v_status FROM public.goods_receipts r
  WHERE r.store_id = v_store AND r.id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'Receipt % is % and takes no lines', p_receipt_id, v_status USING ERRCODE = 'ST003';
  END IF;

  IF p_entry_id IS NOT NULL THEN
    SELECT l.* INTO v_line FROM public.goods_receipt_lines l
    WHERE l.store_id = v_store AND l.receipt_id = p_receipt_id AND p_entry_id = ANY (l.entry_ids);
    v_repeated := FOUND;
  END IF;

  IF NOT v_repeated THEN
    SELECT l.* INTO v_line
    FROM public.goods_receipt_lines l
    LEFT JOIN public.goods_receipt_line_costs c ON c.store_id = v_store AND c.line_id = l.id
    WHERE p_entry_id IS NOT NULL
      AND l.store_id = v_store AND l.receipt_id = p_receipt_id AND l.variant_id = p_variant_id
      AND l.quantity + p_quantity <= 999999
      AND CASE
        -- No cost said: the line that has none yet, or the product's only line.
        WHEN v_cost IS NULL THEN c.unit_cost IS NULL OR (
          SELECT count(*) FROM public.goods_receipt_lines o
          WHERE o.store_id = v_store AND o.receipt_id = p_receipt_id AND o.variant_id = p_variant_id) = 1
        ELSE p_match_cost AND c.unit_cost = v_cost
      END
    ORDER BY (c.unit_cost IS NULL) DESC, l.sort_order, l.id
    LIMIT 1;

    IF FOUND THEN
      v_before := v_line.quantity;
      UPDATE public.goods_receipt_lines l
      SET quantity = l.quantity + p_quantity,
          entry_ids = l.entry_ids || p_entry_id
      WHERE l.id = v_line.id RETURNING l.* INTO v_line;
    ELSE
      INSERT INTO public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order, entry_ids)
      VALUES (p_receipt_id, p_variant_id, p_quantity, p_sort_order,
              CASE WHEN p_entry_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[p_entry_id] END)
      RETURNING * INTO v_line;
      IF v_cost IS NOT NULL THEN
        INSERT INTO public.goods_receipt_line_costs (line_id, unit_cost) VALUES (v_line.id, v_cost);
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_line.id, 'receipt_id', v_line.receipt_id, 'variant_id', v_line.variant_id,
    'quantity', v_line.quantity, 'sort_order', v_line.sort_order, 'created_at', v_line.created_at,
    'unit_cost', (SELECT c.unit_cost FROM public.goods_receipt_line_costs c WHERE c.line_id = v_line.id),
    'previous_quantity', v_before, 'repeated', v_repeated);
END;
$function$;
REVOKE ALL ON FUNCTION public.add_goods_receipt_line(uuid, uuid, integer, numeric, integer, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_goods_receipt_line(uuid, uuid, integer, numeric, integer, uuid, boolean) TO service_role, store_api;
