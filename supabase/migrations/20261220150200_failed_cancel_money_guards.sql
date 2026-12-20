-- #496 review: the owner's cancel of a failed order records what is due back (order_failed_cancels, Q-11). Two
-- guards keep the money in line with that record.
--   guard_failed_cancel_refund (ST168): transfers back on such an order (S11 returns with no goods) add up to at most
--     refund_due, so the delivery fee kept for a customer's fault is not refunded by mistake.
--   guard_failed_cancel_transfer_void (DL038): a transfer on such an order is no longer voided, because the refund was
--     worked out from it and the record is written once.

CREATE FUNCTION public.guard_failed_cancel_refund()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_due numeric(12,2);
  v_done numeric(12,2);
BEGIN
  IF NEW.order_id IS NULL OR NEW.status NOT IN ('posted', 'needs_owner') THEN
    RETURN NEW;
  END IF;
  SELECT c.refund_due INTO v_due FROM public.order_failed_cancels AS c WHERE c.order_id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(sum(r.refund_total), 0) INTO v_done
  FROM public.customer_returns AS r
  WHERE r.order_id = NEW.order_id AND r.status IN ('posted', 'needs_owner') AND r.id <> NEW.id;
  IF v_done + NEW.refund_total > v_due THEN
    RAISE EXCEPTION 'At most % can be transferred back', GREATEST(v_due - v_done, 0) USING ERRCODE = 'ST168';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_failed_cancel_refund() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_customer_returns_failed_cancel BEFORE INSERT OR UPDATE OF refund_total, status ON public.customer_returns
  FOR EACH ROW EXECUTE FUNCTION public.guard_failed_cancel_refund();

CREATE FUNCTION public.guard_failed_cancel_transfer_void()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.order_failed_cancels AS c WHERE c.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'The refund of order % was worked out from its transfers, so they stay as they are', NEW.order_id
      USING ERRCODE = 'DL038';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_failed_cancel_transfer_void() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_order_transfers_failed_cancel BEFORE UPDATE OF voided_at ON public.order_transfers
  FOR EACH ROW EXECUTE FUNCTION public.guard_failed_cancel_transfer_void();
