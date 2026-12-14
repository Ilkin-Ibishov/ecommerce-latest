-- S6 till payments (design note §1.4, rules §5): what lowers a till customer's debt. A repayment has a method (cash,
-- card terminal or kartdan karta); a write-off (owner only, checked by record_counter_debt_entry) has a reason.
-- Append-only: a mistake is corrected by a new row, never an edit (ST088). That row is a reversal: the owner undoes
-- one repayment or write-off, with a reason, at most once (reverse_counter_debt_entry); it puts the amount back on the
-- balance. Written only by those two SECURITY DEFINER functions. Starts empty: the same on an empty database and on
-- one with rows.
CREATE TABLE public.counter_debt_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  customer_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('repayment', 'write_off', 'reversal')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text,
  reason text,
  reverses_entry_id uuid,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_counter_debt_entries_method CHECK (
    (kind = 'repayment' AND method IN ('cash', 'card', 'card_to_card')) OR (kind <> 'repayment' AND method IS NULL)),
  CONSTRAINT chk_counter_debt_entries_reason CHECK (
    kind = 'repayment' OR (reason IS NOT NULL AND char_length(trim(reason)) > 0)),
  CONSTRAINT chk_counter_debt_entries_reverses CHECK ((kind = 'reversal') = (reverses_entry_id IS NOT NULL)),
  CONSTRAINT counter_debt_entries_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT counter_debt_entries_reverses_entry_id_fkey FOREIGN KEY (store_id, reverses_entry_id)
    REFERENCES public.counter_debt_entries(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT counter_debt_entries_customer_id_fkey FOREIGN KEY (store_id, customer_id)
    REFERENCES public.counter_customers(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT counter_debt_entries_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_counter_debt_entries_customer ON public.counter_debt_entries (customer_id, created_at);
CREATE INDEX idx_counter_debt_entries_store_created ON public.counter_debt_entries (store_id, created_at);
CREATE INDEX idx_counter_debt_entries_actor ON public.counter_debt_entries (store_id, actor_id);
-- An entry is reversed at most once.
CREATE UNIQUE INDEX uq_counter_debt_entries_reverses ON public.counter_debt_entries (reverses_entry_id);

CREATE FUNCTION public.trg_counter_debt_entries_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'counter_debt_entries rows are written once and never changed' USING ERRCODE = 'ST088';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_counter_debt_entries_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.counter_debt_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.counter_debt_entries FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.counter_debt_entries TO authenticated, store_api;
GRANT ALL ON TABLE public.counter_debt_entries TO service_role;
CREATE POLICY "CounterDebtEntries: admin read" ON public.counter_debt_entries
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.counter_debt_entries
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.counter_debt_entries AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
-- Sorts before the store guards, so any update or delete reports ST088.
CREATE TRIGGER trg_counter_debt_entries_append_only BEFORE UPDATE OR DELETE ON public.counter_debt_entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_debt_entries_append_only();
CREATE TRIGGER trg_counter_debt_entries_guard_store_id BEFORE UPDATE ON public.counter_debt_entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_counter_debt_entries_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.counter_debt_entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
