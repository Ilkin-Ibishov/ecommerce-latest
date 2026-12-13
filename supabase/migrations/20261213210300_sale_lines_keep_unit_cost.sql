-- S3: each counter sale line and order line keeps the unit cost it was sold at (rules §2, §6).
-- The cost sits in an owner-only table beside the line, because a seller's token reads the line tables
-- directly and RLS governs rows, not columns. It is the variant's average when the line is written,
-- nobody sends it, and a kept cost never changes.
ALTER TABLE public.counter_sale_lines
  ADD CONSTRAINT counter_sale_lines_store_sale_line_key UNIQUE (store_id, sale_id, line_no);
ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_store_id_id_key UNIQUE (store_id, id);

CREATE TABLE public.counter_sale_line_costs (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  sale_id uuid NOT NULL,
  line_no integer NOT NULL,
  unit_cost numeric(12,4) CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sale_id, line_no),
  FOREIGN KEY (store_id, sale_id, line_no)
    REFERENCES public.counter_sale_lines(store_id, sale_id, line_no) ON DELETE CASCADE
);

CREATE TABLE public.order_item_costs (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  item_id uuid PRIMARY KEY,
  unit_cost numeric(12,4) CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, item_id) REFERENCES public.order_items(store_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_counter_sale_line_costs_store ON public.counter_sale_line_costs (store_id);
CREATE INDEX idx_order_item_costs_store ON public.order_item_costs (store_id);

-- A kept cost never changes. A row goes only with its line (cascade).
-- One exception (#316, Ilkin 2026-12-13): a counter sale parked for the owner because stock was short
-- takes its cost when the owner approves it. post_pending_counter_sale sets the transaction-local
-- setting inventory.reprice_parked_sale to the sale id, rewrites unit_cost only, and clears it.
CREATE FUNCTION public.trg_sale_line_cost_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  -- Nested, because plpgsql resolves every NEW field in one condition (order rows have no sale_id).
  IF TG_TABLE_NAME = 'counter_sale_line_costs' THEN
    IF current_setting('inventory.reprice_parked_sale', true) = NEW.sale_id::text
       AND NEW.sale_id = OLD.sale_id AND NEW.line_no = OLD.line_no AND NEW.store_id = OLD.store_id
       AND NEW.created_at = OLD.created_at
       AND EXISTS (SELECT 1 FROM public.counter_sales cs WHERE cs.id = NEW.sale_id AND cs.status = 'needs_owner') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'The unit cost kept on a sale line never changes' USING ERRCODE = 'ST062';
END;
$function$;

ALTER TABLE public.counter_sale_line_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_item_costs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['counter_sale_line_costs', 'order_item_costs'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated, store_api', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated, store_api', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY "SaleLineCosts: admin read" ON public.%I FOR SELECT TO authenticated USING (public.is_admin())', t);
    EXECUTE format('CREATE POLICY store_api_scope ON public.%I FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()))', t);
    EXECUTE format('CREATE POLICY store_isolation ON public.%I AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api '
      'USING (store_id = (SELECT public.current_store_id())) WITH CHECK (store_id = (SELECT public.current_store_id()))', t);
    EXECUTE format('CREATE TRIGGER trg_%s_guard_store_id BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable()', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write()', t, t);
    -- Sorts before trg_<table>_guard_store_id, so any update reports ST062.
    EXECUTE format('CREATE TRIGGER trg_%s_append_only BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.trg_sale_line_cost_immutable()', t, t);
  END LOOP;
END $$;

-- Existing lines: the cost row of their own sale movement, else the variant's cost today.
INSERT INTO public.counter_sale_line_costs (store_id, sale_id, line_no, unit_cost)
SELECT csl.store_id, csl.sale_id, csl.line_no, COALESCE((
  SELECT smc.unit_cost
  FROM public.stock_movements sm
  JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
  WHERE sm.transaction_id = csl.sale_id AND sm.variant_id = csl.variant_id AND sm.quantity_delta < 0
  ORDER BY sm.created_at, sm.id
  LIMIT 1
), (SELECT COALESCE(vc.avg_cost, vc.cost_price) FROM public.variant_costs vc WHERE vc.variant_id = csl.variant_id))
FROM public.counter_sale_lines csl
WHERE csl.variant_id IS NOT NULL;

INSERT INTO public.order_item_costs (store_id, item_id, unit_cost)
SELECT oi.store_id, oi.id, COALESCE((
  SELECT smc.unit_cost
  FROM public.stock_movements sm
  JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
  WHERE sm.reference_type = 'order' AND sm.reference_id = oi.order_id::text
    AND sm.variant_id = oi.variant_id AND sm.quantity_delta < 0
  ORDER BY sm.created_at, sm.id
  LIMIT 1
), (SELECT COALESCE(vc.avg_cost, vc.cost_price) FROM public.variant_costs vc WHERE vc.variant_id = oi.variant_id))
FROM public.order_items oi
WHERE oi.variant_id IS NOT NULL;

-- A new line keeps the variant's average at the moment it is written. A line with no variant (a box
-- sold as a bundle line) keeps none here; box cost is S13.
CREATE FUNCTION public.trg_sale_line_keep_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_cost numeric(12,4);
BEGIN
  IF NEW.variant_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(vc.avg_cost, vc.cost_price) INTO v_cost
  FROM public.variant_costs vc WHERE vc.variant_id = NEW.variant_id;
  IF TG_TABLE_NAME = 'counter_sale_lines' THEN
    INSERT INTO public.counter_sale_line_costs (store_id, sale_id, line_no, unit_cost)
    VALUES (NEW.store_id, NEW.sale_id, NEW.line_no, v_cost);
  ELSE
    INSERT INTO public.order_item_costs (store_id, item_id, unit_cost)
    VALUES (NEW.store_id, NEW.id, v_cost);
  END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sale_line_keep_cost() FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.trg_sale_line_cost_immutable() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER counter_sale_lines_cost_keep
AFTER INSERT ON public.counter_sale_lines
FOR EACH ROW EXECUTE FUNCTION public.trg_sale_line_keep_cost();

CREATE TRIGGER trg_order_items_cost_keep
AFTER INSERT ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.trg_sale_line_keep_cost();
