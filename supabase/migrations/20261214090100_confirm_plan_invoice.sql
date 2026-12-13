-- S15: the platform owner confirms a plan invoice (design note docs/design-notes/s15-plans-and-trial.md §2).
-- Sets the period the payment covers, under a lock on the store row so two confirmations of one store queue up.
-- The new period starts when the last paid period of the same or a higher plan ends, or now when there is none
-- (an upgrade starts at once; no proration of a lower period in force). Paid lower periods that have not started
-- and would overlap it keep their order and length and move to after it, so a paid month is never lost and a
-- renewal of Pro goes before a planned move down (audit finding 3). A move down from Pro keeps Pro, and its domain,
-- to the end of the paid month. The plan in force at a moment is the highest plan whose paid period covers it
-- (the API reads it the same way, lib/platform/plan-state.ts).
-- New function only: applies to an empty database and to one with rows.

CREATE FUNCTION public.confirm_plan_invoice(p_invoice_id uuid, p_actor text, p_now timestamptz)
 RETURNS public.store_plan_invoices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_inv public.store_plan_invoices;
  v_store uuid;
  v_now timestamptz := coalesce(p_now, now());
  v_start timestamptz;
  v_end timestamptz;
  v_first_queued timestamptz;
  v_rank int;
BEGIN
  SELECT i.store_id INTO v_store FROM public.store_plan_invoices i WHERE i.id = p_invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan invoice not found' USING ERRCODE = 'ST150';
  END IF;

  PERFORM 1 FROM public.stores s WHERE s.id = v_store FOR UPDATE;
  SELECT i.* INTO v_inv FROM public.store_plan_invoices i WHERE i.id = p_invoice_id FOR UPDATE;
  IF v_inv.status NOT IN ('open', 'claimed') THEN
    RAISE EXCEPTION 'Plan invoice is not waiting for payment' USING ERRCODE = 'ST151';
  END IF;

  v_rank := array_position(ARRAY['start', 'business', 'pro'], v_inv.plan);

  SELECT max(i.period_end) INTO v_start
  FROM public.store_plan_invoices i
  WHERE i.store_id = v_store AND i.status = 'paid' AND i.period_end > v_now
    AND array_position(ARRAY['start', 'business', 'pro'], i.plan) >= v_rank;
  v_start := coalesce(v_start, v_now);
  v_end := v_start + CASE WHEN v_inv.billing_interval = 'yearly' THEN interval '1 year' ELSE interval '1 month' END;

  SELECT min(i.period_start) INTO v_first_queued
  FROM public.store_plan_invoices i
  WHERE i.store_id = v_store AND i.status = 'paid' AND i.period_start > v_now AND i.period_end > v_start
    AND array_position(ARRAY['start', 'business', 'pro'], i.plan) < v_rank;
  IF v_first_queued IS NOT NULL AND v_first_queued < v_end THEN
    UPDATE public.store_plan_invoices i
    SET period_start = i.period_start + (v_end - v_first_queued),
        period_end = i.period_end + (v_end - v_first_queued)
    WHERE i.store_id = v_store AND i.status = 'paid' AND i.period_start >= v_first_queued
      AND array_position(ARRAY['start', 'business', 'pro'], i.plan) < v_rank;
  END IF;

  UPDATE public.store_plan_invoices i
  SET status = 'paid',
      period_start = v_start,
      period_end = v_end,
      decided_at = v_now,
      decided_by = p_actor
  WHERE i.id = p_invoice_id
  RETURNING i.* INTO v_inv;

  RETURN v_inv;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_plan_invoice(uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_plan_invoice(uuid, text, timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_plan_invoice(uuid, text, timestamptz) TO service_role;
