-- S11 returns (rules §5: "a return of a debt sale first lowers the debt"): a fourth kind of debt entry, 'return'. It
-- lowers the customer's balance like a repayment but is no money: it carries the return it came from (return_id)
-- and a reason, never a method. counter_customer_debts already counts every kind but a reversal as paid, so the
-- balance needs no change. Only post_customer_return (20261216110300) writes it; reverse_counter_debt_entry refuses
-- it (20261216110500). Existing rows are repayments, write-offs and reversals with no return_id: the new checks hold
-- for them, so it applies the same way to an empty database and to one with rows.
ALTER TABLE public.counter_debt_entries DROP CONSTRAINT counter_debt_entries_kind_check;
ALTER TABLE public.counter_debt_entries
  ADD CONSTRAINT counter_debt_entries_kind_check CHECK (kind IN ('repayment', 'write_off', 'reversal', 'return'));
ALTER TABLE public.counter_debt_entries ADD COLUMN return_id uuid;
ALTER TABLE public.counter_debt_entries
  ADD CONSTRAINT chk_counter_debt_entries_return CHECK ((kind = 'return') = (return_id IS NOT NULL));
ALTER TABLE public.counter_debt_entries
  ADD CONSTRAINT counter_debt_entries_return_id_fkey FOREIGN KEY (store_id, return_id)
    REFERENCES public.customer_returns(store_id, id) ON DELETE RESTRICT;
CREATE INDEX idx_counter_debt_entries_return ON public.counter_debt_entries (store_id, return_id)
  WHERE return_id IS NOT NULL;
