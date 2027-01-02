-- #959 (docs/design-notes/earn-02.md): sale_attribution_changes, append-only, store isolation, read for sales.attribute.
-- No FK on entity_id: it names a counter sale or an order. The change functions refuse a missing row in the store.
-- Applies to an empty database and to one with rows: a new empty table.
-- Rollback: supabase/rollbacks/20270102130600_sale_attribution_changes.down.sql

CREATE TABLE public.sale_attribution_changes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  field text NOT NULL,
  old_user_id uuid,
  new_user_id uuid NOT NULL,
  changed_by uuid NOT NULL,
  reason text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_attribution_changes_entity_type_check CHECK (entity_type IN ('counter_sale', 'order')),
  CONSTRAINT sale_attribution_changes_field_check CHECK (field IN ('seller', 'carrier')),
  CONSTRAINT sale_attribution_changes_reason_check CHECK (char_length(btrim(reason)) BETWEEN 1 AND 200),
  CONSTRAINT sale_attribution_changes_old_user_fkey FOREIGN KEY (store_id, old_user_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT sale_attribution_changes_new_user_fkey FOREIGN KEY (store_id, new_user_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT sale_attribution_changes_changed_by_fkey FOREIGN KEY (store_id, changed_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX sale_attribution_changes_entity_idx
  ON public.sale_attribution_changes (store_id, entity_type, entity_id, changed_at);

ALTER TABLE public.sale_attribution_changes ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.sale_attribution_changes', true);
REVOKE ALL ON TABLE public.sale_attribution_changes FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.sale_attribution_changes TO authenticated, store_api;
GRANT ALL ON TABLE public.sale_attribution_changes TO service_role;

CREATE POLICY "SaleAttributionChanges: team read" ON public.sale_attribution_changes
  FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('sales.attribute')));

CREATE FUNCTION public.trg_sale_attribution_changes_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'sale_attribution_changes rows are written once and never changed' USING ERRCODE = 'ST190';
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sale_attribution_changes_append_only() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_sale_attribution_changes_append_only
  BEFORE UPDATE OR DELETE ON public.sale_attribution_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_sale_attribution_changes_append_only();

CREATE TRIGGER trg_sale_attribution_changes_guard_store_id
  BEFORE UPDATE ON public.sale_attribution_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_sale_attribution_changes_store_api_guard
  BEFORE INSERT OR DELETE OR UPDATE ON public.sale_attribution_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
