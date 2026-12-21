-- #407 PR 2 (docs/design-notes/bank-commission-407.md §3, §4, §11): payment channels (POS terminals and installment
-- plans) and their append-only rate history, plus payment_channel_rate(channel_id).
-- RLS: store_isolation + store_api_scope; authenticated SELECT is owner-only (is_admin()) because markup_pct and
-- pct/fixed_fee are hidden from sellers (BR-13). Writes go only through owner SECURITY DEFINER functions (PR 3).
-- Applies cleanly to an empty database and to one with existing rows (tables start empty; backfill is 20261221170200).
-- Rollback: supabase/rollbacks/20261221170000_payment_channels_tables.down.sql

CREATE TABLE public.payment_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('pos', 'installment')),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  bank_name text NOT NULL CHECK (char_length(btrim(bank_name)) BETWEEN 1 AND 80),
  term_months integer CHECK (term_months IS NULL OR (term_months BETWEEN 1 AND 36)),
  pos_channel_id uuid,
  refund_returns_commission boolean NOT NULL DEFAULT false,
  markup_pct numeric(5,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_channels_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT payment_channels_unique_plan UNIQUE (store_id, pos_channel_id, label, term_months),
  CONSTRAINT chk_payment_channels_kind CHECK (
    (kind = 'pos' AND term_months IS NULL AND pos_channel_id IS NULL AND markup_pct = 0)
    OR (kind = 'installment' AND term_months BETWEEN 1 AND 36 AND pos_channel_id IS NOT NULL
        AND NOT refund_returns_commission AND markup_pct >= 0 AND markup_pct <= 50)
  ),
  -- DEFERRABLE INITIALLY DEFERRED so purge_store_data can delete all store channels in one statement.
  CONSTRAINT payment_channels_pos_channel_fkey FOREIGN KEY (store_id, pos_channel_id)
    REFERENCES public.payment_channels(store_id, id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT payment_channels_created_by_fkey FOREIGN KEY (store_id, created_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_payment_channels_pos_label
  ON public.payment_channels (store_id, lower(btrim(label)))
  WHERE kind = 'pos' AND active;
CREATE INDEX idx_payment_channels_store_active ON public.payment_channels (store_id, kind, active);
CREATE INDEX idx_payment_channels_pos ON public.payment_channels (store_id, pos_channel_id)
  WHERE pos_channel_id IS NOT NULL;
CREATE INDEX idx_payment_channels_created_by ON public.payment_channels (store_id, created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE public.payment_channel_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  channel_id uuid NOT NULL,
  pct numeric(5,2) NOT NULL CHECK (pct >= 0 AND pct <= 30),
  fixed_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (fixed_fee >= 0 AND fixed_fee <= 100),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_channel_rates_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_channel_rates_created_by_fkey FOREIGN KEY (store_id, created_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_payment_channel_rates_channel_created
  ON public.payment_channel_rates (channel_id, created_at DESC, id DESC);
CREATE INDEX idx_payment_channel_rates_store_created ON public.payment_channel_rates (store_id, created_at);
CREATE INDEX idx_payment_channel_rates_created_by ON public.payment_channel_rates (store_id, created_by)
  WHERE created_by IS NOT NULL;

-- Validates BR-1a: an installment plan must point to a POS terminal of the same store and cannot be active while its
-- linked terminal is inactive. Also validates kind immutable on update.
CREATE FUNCTION public.trg_payment_channels_validate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_pos_kind text;
  v_pos_active boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'Payment channel kind cannot change' USING ERRCODE = 'ST208';
  END IF;
  IF NEW.kind = 'installment' THEN
    SELECT c.kind, c.active INTO v_pos_kind, v_pos_active
    FROM public.payment_channels c
    WHERE c.store_id = NEW.store_id AND c.id = NEW.pos_channel_id
    FOR SHARE;
    IF NOT FOUND OR v_pos_kind <> 'pos' THEN
      RAISE EXCEPTION 'Installment plan must link to a POS terminal in this store' USING ERRCODE = 'ST208';
    END IF;
    IF NEW.active AND NOT v_pos_active THEN
      RAISE EXCEPTION 'Installment plan cannot be active while its POS terminal is inactive' USING ERRCODE = 'ST208';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_payment_channels_validate() FROM PUBLIC, anon, authenticated, store_api;

-- Deactivating a POS terminal deactivates all installment plans linked to it (BR-1a).
CREATE FUNCTION public.trg_payment_channels_cascade_inactive()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.active AND NOT NEW.active AND NEW.kind = 'pos' THEN
    UPDATE public.payment_channels
    SET active = false
    WHERE store_id = NEW.store_id AND pos_channel_id = NEW.id AND active;
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_payment_channels_cascade_inactive() FROM PUBLIC, anon, authenticated, store_api;

-- Enforces BR-2 rate caps per channel kind: POS 0-10%, installment 0-30%.
CREATE FUNCTION public.trg_payment_channel_rates_validate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_kind text;
BEGIN
  SELECT c.kind INTO v_kind
  FROM public.payment_channels c
  WHERE c.store_id = NEW.store_id AND c.id = NEW.channel_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment channel not found in this store' USING ERRCODE = 'ST208';
  END IF;
  IF v_kind = 'pos' AND NEW.pct > 10 THEN
    RAISE EXCEPTION 'POS terminal commission rate must be from 0 to 10' USING ERRCODE = 'ST177';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_payment_channel_rates_validate() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_payment_channels_validate
  BEFORE INSERT OR UPDATE ON public.payment_channels
  FOR EACH ROW EXECUTE FUNCTION public.trg_payment_channels_validate();
CREATE TRIGGER trg_payment_channels_cascade_inactive
  AFTER UPDATE OF active ON public.payment_channels
  FOR EACH ROW EXECUTE FUNCTION public.trg_payment_channels_cascade_inactive();
CREATE TRIGGER trg_payment_channels_guard_store_id
  BEFORE UPDATE ON public.payment_channels
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_payment_channels_store_api_guard
  BEFORE INSERT OR DELETE OR UPDATE ON public.payment_channels
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_payment_channel_rates_validate
  BEFORE INSERT ON public.payment_channel_rates
  FOR EACH ROW EXECUTE FUNCTION public.trg_payment_channel_rates_validate();
CREATE TRIGGER trg_payment_channel_rates_append_only
  BEFORE UPDATE OR DELETE ON public.payment_channel_rates
  FOR EACH ROW EXECUTE FUNCTION public.trg_s8_money_append_only();
CREATE TRIGGER trg_payment_channel_rates_guard_store_id
  BEFORE UPDATE ON public.payment_channel_rates
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_payment_channel_rates_store_api_guard
  BEFORE INSERT OR DELETE OR UPDATE ON public.payment_channel_rates
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.payment_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_channels FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.payment_channels TO authenticated, store_api;
GRANT ALL ON TABLE public.payment_channels TO service_role;
CREATE POLICY "payment_channels: owner read" ON public.payment_channels
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.payment_channels
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.payment_channels AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));

ALTER TABLE public.payment_channel_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_channel_rates FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.payment_channel_rates TO authenticated, store_api;
GRANT ALL ON TABLE public.payment_channel_rates TO service_role;
CREATE POLICY "payment_channel_rates: owner read" ON public.payment_channel_rates
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.payment_channel_rates
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.payment_channel_rates AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));

-- Returns the newest rate (pct, fixed_fee) for a channel, or 0 rows (NULL into variables) when no rate is set (BR-19).
CREATE FUNCTION public.payment_channel_rate(p_channel_id uuid)
RETURNS TABLE (pct numeric(5,2), fixed_fee numeric(12,2))
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT r.pct, r.fixed_fee
  FROM public.payment_channel_rates r
  WHERE r.channel_id = p_channel_id
  ORDER BY r.created_at DESC, r.id DESC
  LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.payment_channel_rate(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.payment_channel_rate(uuid) TO service_role;
