-- S13 gift boxes (design note §Data, rules §11): the parts list of a box. 2-20 lines, qty 1-99, checked as a whole
-- by save_gift_box; a part's variant cannot be deleted while a box uses it (ON DELETE RESTRICT). Written only through
-- save_gift_box (service role); clients read their store's rows. Starts empty: the same on an empty database and on
-- one with rows.
CREATE TABLE public.bundle_parts (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  box_product_id uuid NOT NULL,
  line_no integer NOT NULL,
  variant_id uuid NOT NULL,
  quantity integer NOT NULL,
  returnable boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bundle_parts_pkey PRIMARY KEY (box_product_id, line_no),
  CONSTRAINT bundle_parts_line_no_check CHECK (line_no BETWEEN 1 AND 20),
  CONSTRAINT bundle_parts_quantity_check CHECK (quantity BETWEEN 1 AND 99),
  CONSTRAINT bundle_parts_box_variant_key UNIQUE (box_product_id, variant_id),
  CONSTRAINT bundle_parts_box_fkey FOREIGN KEY (store_id, box_product_id)
    REFERENCES public.products(store_id, id) ON DELETE CASCADE,
  CONSTRAINT bundle_parts_variant_fkey FOREIGN KEY (store_id, variant_id)
    REFERENCES public.product_variants(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_bundle_parts_variant ON public.bundle_parts (store_id, variant_id);

ALTER TABLE public.bundle_parts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bundle_parts FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.bundle_parts TO authenticated, store_api;
GRANT ALL ON TABLE public.bundle_parts TO service_role;
CREATE POLICY "BundleParts: admin read" ON public.bundle_parts
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.bundle_parts
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.bundle_parts AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_bundle_parts_guard_store_id BEFORE UPDATE ON public.bundle_parts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_bundle_parts_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bundle_parts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
