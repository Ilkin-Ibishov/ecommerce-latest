-- S3: the owner's cost correction is forward only and recorded; the opening cost is required when a
-- variant is created (rules §2: 0 only with the "pulsuz" tick, except a variant that tracks no stock).
CREATE TABLE public.variant_cost_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  variant_id uuid NOT NULL,
  old_cost numeric(12,4) NOT NULL,
  new_cost numeric(12,4) NOT NULL CHECK (new_cost >= 0),
  note text NOT NULL CHECK (length(btrim(note)) > 0),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, variant_id) REFERENCES public.product_variants(store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, actor_id) REFERENCES public.users(store_id, id)
);

CREATE INDEX idx_variant_cost_corrections_variant ON public.variant_cost_corrections (variant_id, created_at);
CREATE INDEX idx_variant_cost_corrections_store ON public.variant_cost_corrections (store_id);

ALTER TABLE public.variant_cost_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.variant_cost_corrections FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.variant_cost_corrections TO authenticated, store_api;
GRANT ALL ON TABLE public.variant_cost_corrections TO service_role;

CREATE POLICY "VariantCostCorrections: admin read" ON public.variant_cost_corrections
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.variant_cost_corrections
  FOR SELECT TO store_api
  USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.variant_cost_corrections AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));

CREATE TRIGGER trg_variant_cost_corrections_guard_store_id
  BEFORE UPDATE ON public.variant_cost_corrections
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_variant_cost_corrections_store_api_guard
  BEFORE INSERT OR DELETE OR UPDATE ON public.variant_cost_corrections
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- The owner sets the cost now; every movement and sale after this uses it. Nothing earlier changes.
CREATE FUNCTION public.correct_variant_cost(
  p_variant_id uuid, p_new_cost numeric, p_note text, p_actor_id uuid, p_is_free boolean DEFAULT false
)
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
  IF NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.role = 'admin' AND u.store_id IS NOT DISTINCT FROM v_store
  ) THEN
    RAISE EXCEPTION 'Only the store owner can correct a cost' USING ERRCODE = '42501';
  END IF;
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

-- The opening cost of a variant that has no movements yet. Required; 0 needs the free tick on a
-- variant that tracks stock.
CREATE FUNCTION public.set_opening_cost(p_variant_id uuid, p_cost numeric, p_is_free boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_track boolean;
  v_cost numeric(12,4) := round(p_cost, 4);
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);
  SELECT pv.store_id, pv.track_stock INTO v_store, v_track FROM public.product_variants pv WHERE pv.id = p_variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  IF p_cost IS NULL THEN
    RAISE EXCEPTION 'A cost price is required' USING ERRCODE = 'ST060';
  END IF;
  IF p_cost < 0 THEN
    RAISE EXCEPTION 'A cost cannot be negative' USING ERRCODE = 'ST018';
  END IF;
  IF p_cost = 0 AND v_track AND NOT COALESCE(p_is_free, false) THEN
    RAISE EXCEPTION 'Cost 0 needs the free tick' USING ERRCODE = 'ST061';
  END IF;
  -- Set once, on a new variant. Any later change is a correction, which keeps a record and a note.
  IF EXISTS (SELECT 1 FROM public.stock_movements sm WHERE sm.variant_id = p_variant_id)
     OR EXISTS (SELECT 1 FROM public.variant_costs vc WHERE vc.variant_id = p_variant_id AND vc.opening_cost IS NOT NULL) THEN
    RAISE EXCEPTION 'The opening cost is set once; correct the cost instead'
      USING ERRCODE = 'ST062';
  END IF;

  PERFORM set_config('inventory.cost_write', 'on', true);
  INSERT INTO public.variant_costs (variant_id, store_id, cost_price, avg_cost, opening_cost, cost_is_free)
  VALUES (p_variant_id, v_store, round(v_cost, 2), v_cost, v_cost, v_cost = 0 AND COALESCE(p_is_free, false))
  ON CONFLICT (variant_id) DO UPDATE
  SET avg_cost = EXCLUDED.avg_cost,
      cost_price = EXCLUDED.cost_price,
      opening_cost = EXCLUDED.opening_cost,
      cost_is_free = EXCLUDED.cost_is_free,
      updated_at = now();
  PERFORM set_config('inventory.cost_write', 'off', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_variant_cost(uuid, numeric, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_opening_cost(uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.correct_variant_cost(uuid, numeric, text, uuid, boolean) TO store_api, service_role;
GRANT EXECUTE ON FUNCTION public.set_opening_cost(uuid, numeric, boolean) TO store_api, service_role;
