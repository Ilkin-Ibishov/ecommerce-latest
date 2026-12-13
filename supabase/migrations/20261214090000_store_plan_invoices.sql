-- S15: plan invoices for manual billing (bible §7, design note docs/design-notes/s15-plans-and-trial.md §2).
-- One row per plan the owner chose. The owner presses "I paid" (claimed); the platform owner confirms (paid) or
-- rejects it. A paid row holds the period it covers; the store's plan at a moment is the paid row whose period
-- covers that moment. Platform data: only the API (service_role) reads or writes it, by explicit store id.
-- Applies to an empty database and to one with rows: the table is new, existing stores get no rows.

CREATE TABLE public.store_plan_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('start', 'business', 'pro')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'yearly')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'AZN' CHECK (currency = 'AZN'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'paid', 'void', 'rejected')),
  claimed_at timestamptz,
  decided_at timestamptz,
  decided_by text,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_plan_invoices_claimed_has_time CHECK (status NOT IN ('claimed') OR claimed_at IS NOT NULL),
  CONSTRAINT store_plan_invoices_paid_has_period CHECK (
    (status = 'paid') = (period_start IS NOT NULL AND period_end IS NOT NULL)
  ),
  CONSTRAINT store_plan_invoices_period_order CHECK (period_end IS NULL OR period_end > period_start),
  CONSTRAINT store_plan_invoices_decided CHECK (status NOT IN ('paid', 'rejected') OR decided_at IS NOT NULL)
);

-- At most one invoice per store waits for payment or for the platform owner.
CREATE UNIQUE INDEX idx_store_plan_invoices_one_pending
  ON public.store_plan_invoices (store_id) WHERE status IN ('open', 'claimed');
CREATE INDEX idx_store_plan_invoices_store ON public.store_plan_invoices (store_id, created_at);

ALTER TABLE public.store_plan_invoices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_plan_invoices FROM anon, authenticated;
GRANT ALL ON TABLE public.store_plan_invoices TO service_role;

CREATE POLICY "StorePlanInvoices: service_role all"
  ON public.store_plan_invoices
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TRIGGER trg_store_plan_invoices_guard_store_id
  BEFORE UPDATE ON public.store_plan_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_store_id_immutable();

CREATE TRIGGER trg_store_plan_invoices_updated_at
  BEFORE UPDATE ON public.store_plan_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
