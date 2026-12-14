-- S8 money page (spec docs/archive/tasks/s8-money-page.md, rules §6 expenses, #279): the shop's running costs (rent,
-- utilities and similar). Buying stock is never an expense: its cost reaches profit through the cost kept on each
-- sale. Each expense says whether it was paid in cash (it then lowers expected cash, kind `expense` of the cash box,
-- and names the store user who paid) or from the bank (it lowers the expected bank balance). Rows are never edited:
-- the owner undoes a mistake with a reversal row (once per expense, never of a reversal). client_key makes a resent
-- request record once. Written only by record_expense and reverse_expense (20261216120400). Append-only (ST179).
-- Owner reads; sellers read nothing here (their cash expense shows in their own answer only). Starts empty: the
-- same on an empty database and on one with rows.
CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('expense', 'reversal')),
  category text CHECK (category IN ('rent', 'utilities', 'salary', 'transport', 'marketing', 'packaging', 'tax', 'other')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_from text CHECK (paid_from IN ('cash', 'bank')),
  spent_on date,
  note text NOT NULL CHECK (char_length(trim(note)) > 0 AND char_length(note) <= 500),
  person_id uuid,
  reverses_id uuid,
  actor_id uuid NOT NULL,
  client_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_expenses_shape CHECK (
    (kind = 'expense' AND category IS NOT NULL AND paid_from IS NOT NULL AND spent_on IS NOT NULL AND reverses_id IS NULL)
    OR (kind = 'reversal' AND category IS NULL AND paid_from IS NULL AND spent_on IS NULL AND person_id IS NULL
        AND reverses_id IS NOT NULL)),
  CONSTRAINT chk_expenses_person CHECK (paid_from IS DISTINCT FROM 'cash' OR person_id IS NOT NULL),
  CONSTRAINT expenses_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT expenses_reverses_id_fkey FOREIGN KEY (store_id, reverses_id)
    REFERENCES public.expenses(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT expenses_person_id_fkey FOREIGN KEY (store_id, person_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT expenses_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_expenses_reverses ON public.expenses (reverses_id);
CREATE UNIQUE INDEX uq_expenses_client_key ON public.expenses (store_id, client_key);
CREATE INDEX idx_expenses_store_spent ON public.expenses (store_id, spent_on);
CREATE INDEX idx_expenses_store_created ON public.expenses (store_id, created_at);
CREATE INDEX idx_expenses_person ON public.expenses (store_id, person_id);
CREATE INDEX idx_expenses_actor ON public.expenses (store_id, actor_id);

-- One append-only guard for every S8 table (ST179).
CREATE FUNCTION public.trg_s8_money_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION '% rows are written once and never changed', TG_TABLE_NAME USING ERRCODE = 'ST179';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_s8_money_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.expenses FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.expenses TO authenticated, store_api;
GRANT ALL ON TABLE public.expenses TO service_role;
CREATE POLICY "Expenses: owner read" ON public.expenses
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.expenses
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.expenses AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_expenses_append_only BEFORE UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.trg_s8_money_append_only();
CREATE TRIGGER trg_expenses_guard_store_id BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_expenses_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
