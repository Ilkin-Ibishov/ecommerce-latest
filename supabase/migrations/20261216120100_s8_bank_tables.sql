-- S8 money page (spec docs/archive/tasks/s8-money-page.md, rules §6 bank): the store's one bank balance, tracked the way the
-- till tracks cash. Written only by the S8 SECURITY DEFINER functions (20261216120300); the owner reads them.
--   bank_settings: the commission rate the owner sets in Settings (0 to 10 %), used to estimate the commission of
--     card money still in transit. One row per store, made by the first save.
--   bank_checks: the start (kind 'start', once per store: the balance in the bank app when the owner starts) and every
--     later check of the real balance, chained by prev_check_id so two checks cannot both follow the same one. Each
--     keeps the cumulative bank totals it saw (`totals`), so the next expected balance = this real balance + what
--     changed since. A difference needs a reason from a fixed list. Never edited.
--   bank_payouts: card money the owner marks received: the business days it covers (Asia/Baku), the card money of
--     each day it took (`day_amounts`, what was still in transit that day) and their total, the amount that arrived
--     and the difference as commission. Card money recorded later for a received day (a courier who hands over late)
--     is in transit again and a later payout takes it. A mistake is undone by a reversal row
--     with a reason (once, never of a reversal); the days then return to the list.
--   bank_movements: money the owner moved into or out of the bank by hand (transfer in, transfer out), reversible the
--     same way.
-- All but bank_settings are append-only (ST179). All start empty: the same on an empty database and on one with rows
-- (a store's bank starts when its owner starts it).
CREATE TABLE public.bank_settings (
  store_id uuid PRIMARY KEY DEFAULT public.default_store_id() REFERENCES public.stores(id),
  commission_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct >= 0 AND commission_pct <= 10),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_settings_updated_by_fkey FOREIGN KEY (store_id, updated_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_bank_settings_updated_by ON public.bank_settings (store_id, updated_by);

CREATE TABLE public.bank_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('start', 'check')),
  prev_check_id uuid,
  actual_balance numeric(14,2) NOT NULL,
  expected_balance numeric(14,2) NOT NULL,
  difference numeric(14,2) NOT NULL,
  reason text CHECK (reason IN ('in_transit', 'commission_difference', 'unrecorded_expense', 'unknown')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  totals jsonb NOT NULL,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_bank_checks_chain CHECK ((kind = 'start') = (prev_check_id IS NULL)),
  CONSTRAINT chk_bank_checks_math CHECK (difference = actual_balance - expected_balance),
  CONSTRAINT chk_bank_checks_start CHECK (kind = 'check' OR (actual_balance >= 0 AND difference = 0)),
  CONSTRAINT chk_bank_checks_reason CHECK (difference = 0 OR reason IS NOT NULL),
  CONSTRAINT bank_checks_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT bank_checks_prev_check_id_fkey FOREIGN KEY (store_id, prev_check_id)
    REFERENCES public.bank_checks(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT bank_checks_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_bank_checks_prev ON public.bank_checks (prev_check_id);
CREATE UNIQUE INDEX uq_bank_checks_start ON public.bank_checks (store_id) WHERE kind = 'start';
CREATE INDEX idx_bank_checks_store_created ON public.bank_checks (store_id, created_at);
CREATE INDEX idx_bank_checks_actor ON public.bank_checks (store_id, actor_id);

CREATE TABLE public.bank_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('payout', 'reversal')),
  days date[],
  day_amounts jsonb,
  card_amount numeric(12,2),
  received_amount numeric(12,2),
  commission numeric(12,2),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  reverses_id uuid,
  actor_id uuid NOT NULL,
  client_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_bank_payouts_shape CHECK (
    (kind = 'payout' AND cardinality(days) > 0 AND jsonb_typeof(day_amounts) = 'object' AND card_amount > 0
     AND received_amount >= 0
     AND commission = card_amount - received_amount AND reverses_id IS NULL)
    OR (kind = 'reversal' AND days IS NULL AND day_amounts IS NULL AND card_amount IS NULL AND received_amount IS NULL AND commission IS NULL
        AND reverses_id IS NOT NULL AND char_length(trim(reason)) > 0)),
  CONSTRAINT bank_payouts_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT bank_payouts_reverses_id_fkey FOREIGN KEY (store_id, reverses_id)
    REFERENCES public.bank_payouts(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT bank_payouts_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_bank_payouts_reverses ON public.bank_payouts (reverses_id);
CREATE UNIQUE INDEX uq_bank_payouts_client_key ON public.bank_payouts (store_id, client_key);
CREATE INDEX idx_bank_payouts_store_created ON public.bank_payouts (store_id, created_at);
CREATE INDEX idx_bank_payouts_actor ON public.bank_payouts (store_id, actor_id);

CREATE TABLE public.bank_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('transfer_in', 'transfer_out', 'reversal')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (char_length(trim(reason)) > 0 AND char_length(reason) <= 500),
  reverses_id uuid,
  actor_id uuid NOT NULL,
  client_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_bank_movements_reverses CHECK ((kind = 'reversal') = (reverses_id IS NOT NULL)),
  CONSTRAINT bank_movements_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT bank_movements_reverses_id_fkey FOREIGN KEY (store_id, reverses_id)
    REFERENCES public.bank_movements(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT bank_movements_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_bank_movements_reverses ON public.bank_movements (reverses_id);
CREATE UNIQUE INDEX uq_bank_movements_client_key ON public.bank_movements (store_id, client_key);
CREATE INDEX idx_bank_movements_store_created ON public.bank_movements (store_id, created_at);
CREATE INDEX idx_bank_movements_actor ON public.bank_movements (store_id, actor_id);

ALTER TABLE public.bank_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bank_settings FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.bank_settings TO authenticated, store_api;
GRANT ALL ON TABLE public.bank_settings TO service_role;
CREATE POLICY "bank_settings: owner read" ON public.bank_settings
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.bank_settings
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.bank_settings AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_bank_settings_guard_store_id BEFORE UPDATE ON public.bank_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_bank_settings_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bank_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.bank_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bank_checks FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.bank_checks TO authenticated, store_api;
GRANT ALL ON TABLE public.bank_checks TO service_role;
CREATE POLICY "bank_checks: owner read" ON public.bank_checks
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.bank_checks
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.bank_checks AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_bank_checks_guard_store_id BEFORE UPDATE ON public.bank_checks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_bank_checks_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bank_checks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_bank_checks_append_only BEFORE UPDATE OR DELETE ON public.bank_checks
  FOR EACH ROW EXECUTE FUNCTION public.trg_s8_money_append_only();

ALTER TABLE public.bank_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bank_payouts FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.bank_payouts TO authenticated, store_api;
GRANT ALL ON TABLE public.bank_payouts TO service_role;
CREATE POLICY "bank_payouts: owner read" ON public.bank_payouts
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.bank_payouts
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.bank_payouts AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_bank_payouts_guard_store_id BEFORE UPDATE ON public.bank_payouts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_bank_payouts_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bank_payouts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_bank_payouts_append_only BEFORE UPDATE OR DELETE ON public.bank_payouts
  FOR EACH ROW EXECUTE FUNCTION public.trg_s8_money_append_only();

ALTER TABLE public.bank_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bank_movements FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.bank_movements TO authenticated, store_api;
GRANT ALL ON TABLE public.bank_movements TO service_role;
CREATE POLICY "bank_movements: owner read" ON public.bank_movements
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.bank_movements
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.bank_movements AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_bank_movements_guard_store_id BEFORE UPDATE ON public.bank_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_bank_movements_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bank_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_bank_movements_append_only BEFORE UPDATE OR DELETE ON public.bank_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_s8_money_append_only();
