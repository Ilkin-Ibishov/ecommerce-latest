-- S7 till close (design note docs/archive/design-notes/s7-till-close.md §1–§2, rules §6): the store's one cash box.
--   cash_closes: the box's start (kind 'start', once per store, by the owner) and every close after it, chained by
--     prev_close_id so two closes of one period cannot both be saved. Each row keeps the cumulative cash totals it saw
--     (`totals`), so expected cash never depends on when a transaction committed. A closed day is never edited or
--     deleted: the only update allowed fills the owner's approval of a seller's close once (ST144).
--   cash_counts: every blind count by denomination, kept even when the closer counts again.
-- Written only by the S7 SECURITY DEFINER functions. Both start empty: the same on an empty database and on one with
-- rows (a store's box starts when its owner starts it; nothing before that counts).
CREATE TABLE public.cash_closes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('start', 'close')),
  prev_close_id uuid,
  count_id uuid,
  opening_amount numeric(12,2) NOT NULL CHECK (opening_amount >= 0),
  expected_amount numeric(12,2) NOT NULL,
  counted_amount numeric(12,2) NOT NULL CHECK (counted_amount >= 0),
  difference numeric(12,2) NOT NULL,
  -- The closer's first count against expected cash at that moment: a recount after seeing the gap cannot hide it.
  first_difference numeric(12,2),
  kept_amount numeric(12,2) NOT NULL CHECK (kept_amount >= 0),
  taken_out_amount numeric(12,2) NOT NULL CHECK (taken_out_amount >= 0),
  taken_by uuid,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  totals jsonb NOT NULL,
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  needs_owner boolean NOT NULL DEFAULT false,
  approved_by uuid,
  approved_at timestamptz,
  approval_note text CHECK (approval_note IS NULL OR char_length(approval_note) <= 500),
  CONSTRAINT chk_cash_closes_chain CHECK ((kind = 'start') = (prev_close_id IS NULL)),
  CONSTRAINT chk_cash_closes_math CHECK (
    difference = counted_amount - expected_amount AND kept_amount + taken_out_amount = counted_amount),
  CONSTRAINT chk_cash_closes_taken_by CHECK (taken_out_amount = 0 OR taken_by IS NOT NULL),
  CONSTRAINT chk_cash_closes_reason CHECK (
    difference = 0 OR (reason IS NOT NULL AND char_length(trim(reason)) > 0)),
  CONSTRAINT chk_cash_closes_approval CHECK (
    (approved_at IS NULL) = (approved_by IS NULL) AND (approved_at IS NULL OR needs_owner)),
  CONSTRAINT cash_closes_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT cash_closes_prev_close_id_fkey FOREIGN KEY (store_id, prev_close_id)
    REFERENCES public.cash_closes(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_closes_taken_by_fkey FOREIGN KEY (store_id, taken_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_closes_closed_by_fkey FOREIGN KEY (store_id, closed_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_closes_approved_by_fkey FOREIGN KEY (store_id, approved_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
-- One period has one close; one start per store.
CREATE UNIQUE INDEX uq_cash_closes_prev ON public.cash_closes (prev_close_id);
CREATE UNIQUE INDEX uq_cash_closes_start ON public.cash_closes (store_id) WHERE kind = 'start';
CREATE INDEX idx_cash_closes_store_closed ON public.cash_closes (store_id, closed_at);
CREATE INDEX idx_cash_closes_taken_by ON public.cash_closes (store_id, taken_by);
CREATE INDEX idx_cash_closes_closed_by ON public.cash_closes (store_id, closed_by);
CREATE INDEX idx_cash_closes_approved_by ON public.cash_closes (store_id, approved_by);
CREATE INDEX idx_cash_closes_needs_owner ON public.cash_closes (store_id) WHERE needs_owner AND approved_at IS NULL;

CREATE TABLE public.cash_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  period_close_id uuid NOT NULL,
  counts jsonb NOT NULL,
  counted_amount numeric(12,2) NOT NULL CHECK (counted_amount >= 0),
  expected_amount numeric(12,2) NOT NULL,
  counted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_counts_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT cash_counts_period_close_id_fkey FOREIGN KEY (store_id, period_close_id)
    REFERENCES public.cash_closes(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_counts_counted_by_fkey FOREIGN KEY (store_id, counted_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_cash_counts_period ON public.cash_counts (period_close_id, counted_by, created_at);
CREATE INDEX idx_cash_counts_counted_by ON public.cash_counts (store_id, counted_by);

-- cash_closes.count_id has no foreign key: cash_counts already points at cash_closes (period_close_id), and a key
-- both ways would be a cycle the store purge cannot order. close_cash_box picks the count itself, under the lock.

CREATE FUNCTION public.trg_cash_closes_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  -- The one change allowed: the owner's approval, filled once on a close that waits for it.
  IF TG_OP = 'UPDATE' AND OLD.needs_owner AND OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL
     AND (to_jsonb(NEW) - ARRAY['approved_by', 'approved_at', 'approval_note'])
       = (to_jsonb(OLD) - ARRAY['approved_by', 'approved_at', 'approval_note']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A cash close is never changed or deleted' USING ERRCODE = 'ST144';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_cash_closes_immutable() FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_cash_counts_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'cash_counts rows are written once and never changed' USING ERRCODE = 'ST144';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_cash_counts_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.cash_closes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cash_closes FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.cash_closes TO authenticated, store_api;
GRANT ALL ON TABLE public.cash_closes TO service_role;
CREATE POLICY "CashCloses: admin read" ON public.cash_closes
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.cash_closes
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.cash_closes AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_cash_closes_immutable BEFORE UPDATE OR DELETE ON public.cash_closes
  FOR EACH ROW EXECUTE FUNCTION public.trg_cash_closes_immutable();
CREATE TRIGGER trg_cash_closes_guard_store_id BEFORE UPDATE ON public.cash_closes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_cash_closes_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.cash_closes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.cash_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cash_counts FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.cash_counts TO authenticated, store_api;
GRANT ALL ON TABLE public.cash_counts TO service_role;
CREATE POLICY "CashCounts: admin read" ON public.cash_counts
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.cash_counts
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.cash_counts AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_cash_counts_append_only BEFORE UPDATE OR DELETE ON public.cash_counts
  FOR EACH ROW EXECUTE FUNCTION public.trg_cash_counts_append_only();
CREATE TRIGGER trg_cash_counts_guard_store_id BEFORE UPDATE ON public.cash_counts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_cash_counts_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.cash_counts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
