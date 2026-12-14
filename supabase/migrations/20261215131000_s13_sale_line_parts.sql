-- S13 gift boxes (spec AC 10-11, design note §Selling): each box sale line keeps how one box splits over its parts.
--   split_box_price(p_price, p_list, p_qty): one box's price over its parts in proportion to list price × qty, in
--     qəpik, largest remainder, ties to the earlier part; all list prices 0 → by quantity. The same rule as
--     allocate() in lib/counter-pricing. 65.00 over 30/25/15/5 → 26.00, 21.67, 13.00, 4.33.
--   sale_line_parts: one row per part of a box line of a till sale or an online order: variant, qty per box, list
--     price, price share of one box, cost weight (the part's kept cost at the sale) and returnable. Returns by parts
--     (S11) split the line's frozen cost by these weights. Written by triggers when the line's cost row is written or
--     repriced (a held sale gets its parts again at approval); readable by the owner only (it carries cost).
-- New table and functions: the same on an empty database and on one with rows (old sale lines get no parts).
CREATE TABLE public.sale_line_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  sale_id uuid,
  line_no integer,
  order_item_id uuid,
  part_no integer NOT NULL,
  variant_id uuid NOT NULL,
  quantity integer NOT NULL,
  list_price numeric(10,2) NOT NULL,
  price_share numeric(12,2) NOT NULL,
  cost_weight numeric(12,4) NOT NULL,
  returnable boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_sale_line_parts_source CHECK (
    (sale_id IS NOT NULL AND line_no IS NOT NULL AND order_item_id IS NULL)
    OR (sale_id IS NULL AND line_no IS NULL AND order_item_id IS NOT NULL)),
  CONSTRAINT chk_sale_line_parts_quantity CHECK (quantity BETWEEN 1 AND 99),
  CONSTRAINT chk_sale_line_parts_amounts CHECK (list_price >= 0 AND price_share >= 0 AND cost_weight >= 0),
  CONSTRAINT sale_line_parts_line_part_key UNIQUE (sale_id, line_no, part_no),
  CONSTRAINT sale_line_parts_item_part_key UNIQUE (order_item_id, part_no),
  CONSTRAINT sale_line_parts_line_fkey FOREIGN KEY (store_id, sale_id, line_no)
    REFERENCES public.counter_sale_lines(store_id, sale_id, line_no) ON DELETE CASCADE,
  CONSTRAINT sale_line_parts_item_fkey FOREIGN KEY (store_id, order_item_id)
    REFERENCES public.order_items(store_id, id) ON DELETE CASCADE,
  CONSTRAINT sale_line_parts_variant_fkey FOREIGN KEY (store_id, variant_id)
    REFERENCES public.product_variants(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_sale_line_parts_variant ON public.sale_line_parts (store_id, variant_id);

ALTER TABLE public.sale_line_parts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sale_line_parts FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.sale_line_parts TO authenticated, store_api;
GRANT ALL ON TABLE public.sale_line_parts TO service_role;
CREATE POLICY "sale_line_parts: admin read" ON public.sale_line_parts
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.sale_line_parts
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.sale_line_parts AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_sale_line_parts_guard_store_id BEFORE UPDATE ON public.sale_line_parts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_sale_line_parts_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.sale_line_parts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE FUNCTION public.split_box_price(p_price numeric, p_list numeric[], p_qty integer[])
RETURNS numeric[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_n integer := COALESCE(array_length(p_list, 1), 0);
  v_cents bigint := round(COALESCE(p_price, 0) * 100)::bigint;
  v_w numeric[] := ARRAY[]::numeric[];
  v_sum numeric := 0;
  v_base bigint[] := ARRAY[]::bigint[];
  v_frac numeric[] := ARRAY[]::numeric[];
  v_left bigint;
  v_out numeric[] := ARRAY[]::numeric[];
  v_i integer;
  v_raw numeric;
BEGIN
  IF v_n = 0 THEN
    RETURN v_out;
  END IF;
  FOR v_i IN 1..v_n LOOP
    v_w := v_w || (GREATEST(COALESCE(p_list[v_i], 0), 0) * COALESCE(p_qty[v_i], 1));
    v_sum := v_sum + v_w[v_i];
  END LOOP;
  IF v_sum = 0 THEN
    v_w := ARRAY[]::numeric[];
    FOR v_i IN 1..v_n LOOP
      v_w := v_w || COALESCE(p_qty[v_i], 1)::numeric;
      v_sum := v_sum + v_w[v_i];
    END LOOP;
  END IF;
  v_left := v_cents;
  FOR v_i IN 1..v_n LOOP
    v_raw := v_cents * v_w[v_i] / v_sum;
    v_base := v_base || floor(v_raw)::bigint;
    v_frac := v_frac || (v_raw - floor(v_raw));
    v_left := v_left - floor(v_raw)::bigint;
  END LOOP;
  -- The qəpik left over go one each to the largest remainders; a tie goes to the earlier part.
  FOR v_i IN
    SELECT o.i FROM unnest(v_frac) WITH ORDINALITY AS o(f, i) ORDER BY o.f DESC, o.i LIMIT v_left
  LOOP
    v_base[v_i] := v_base[v_i] + 1;
  END LOOP;
  FOR v_i IN 1..v_n LOOP
    v_out := v_out || (v_base[v_i]::numeric / 100);
  END LOOP;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.split_box_price(numeric, numeric[], integer[]) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.split_box_price(numeric, numeric[], integer[]) TO service_role;

-- Writes the parts of one box line. p_sale_id/p_line_no for a till line, p_item_id for an order line.
CREATE FUNCTION public.write_sale_line_parts(
  p_store_id uuid, p_variant_id uuid, p_one_box_price numeric, p_sale_id uuid, p_line_no integer, p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_box uuid;
  v_list numeric[];
  v_qty integer[];
  v_split numeric[];
BEGIN
  SELECT p.id INTO v_box FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = p_variant_id AND p.kind = 'bundle';
  IF v_box IS NULL THEN
    RETURN;
  END IF;
  IF p_item_id IS NULL THEN
    DELETE FROM public.sale_line_parts WHERE sale_id = p_sale_id AND line_no = p_line_no;
  ELSE
    DELETE FROM public.sale_line_parts WHERE order_item_id = p_item_id;
  END IF;
  SELECT array_agg(pv.price ORDER BY bp.line_no), array_agg(bp.quantity ORDER BY bp.line_no)
    INTO v_list, v_qty
  FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
  WHERE bp.box_product_id = v_box;
  IF v_list IS NULL THEN
    RETURN;
  END IF;
  v_split := public.split_box_price(p_one_box_price, v_list, v_qty);
  INSERT INTO public.sale_line_parts (store_id, sale_id, line_no, order_item_id, part_no, variant_id, quantity,
                                      list_price, price_share, cost_weight, returnable)
  SELECT p_store_id, p_sale_id, p_line_no, p_item_id, x.rn, x.variant_id, x.quantity, x.price,
         v_split[x.rn], x.cost, x.returnable
  FROM (
    SELECT row_number() OVER (ORDER BY bp.line_no)::integer AS rn, bp.variant_id, bp.quantity, pv.price,
           COALESCE(vc.avg_cost, vc.cost_price, 0) AS cost, bp.returnable
    FROM public.bundle_parts bp
    JOIN public.product_variants pv ON pv.id = bp.variant_id
    LEFT JOIN public.variant_costs vc ON vc.variant_id = bp.variant_id
    WHERE bp.box_product_id = v_box
  ) x;
END;
$function$;
REVOKE ALL ON FUNCTION public.write_sale_line_parts(uuid, uuid, numeric, uuid, integer, uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.trg_counter_line_parts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_line public.counter_sale_lines%ROWTYPE;
BEGIN
  SELECT * INTO v_line FROM public.counter_sale_lines WHERE sale_id = NEW.sale_id AND line_no = NEW.line_no;
  IF FOUND THEN
    PERFORM public.write_sale_line_parts(v_line.store_id, v_line.variant_id, v_line.charged_unit_price,
                                         v_line.sale_id, v_line.line_no, NULL);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_counter_line_parts() FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.trg_counter_line_parts() TO service_role;

CREATE FUNCTION public.trg_order_item_parts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
BEGIN
  SELECT * INTO v_item FROM public.order_items WHERE id = NEW.item_id;
  IF FOUND AND v_item.variant_id IS NOT NULL THEN
    PERFORM public.write_sale_line_parts(v_item.store_id, v_item.variant_id, v_item.product_price_snapshot,
                                         NULL, NULL, v_item.id);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_item_parts() FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.trg_order_item_parts() TO service_role;

CREATE TRIGGER trg_counter_sale_line_costs_parts AFTER INSERT OR UPDATE OF unit_cost ON public.counter_sale_line_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_line_parts();
CREATE TRIGGER trg_order_item_costs_parts AFTER INSERT OR UPDATE OF unit_cost ON public.order_item_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_item_parts();
