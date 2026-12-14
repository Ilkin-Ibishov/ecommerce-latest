-- #349 (rules §5, Ilkin 2026-12-13, stock audit Q10): an exchange where no money goes out needs no approval.
-- In v1 an exchange is a seller's till return plus a new till sale. The seller records the return (it waits for the
-- owner, moving nothing), rings up the new sale, then links the two: post_return_by_exchange posts the waiting return
-- at once when the new sale takes, for each way the return would give money back (counter_return_split), at least
-- that much the same way. The two then cancel out: cash handed back is the cash the sale took, card back is card in,
-- debt lowered is debt raised. If the link never happens, the return still waits for the owner as before.
-- A sale settles at most one return, and a sale that settled an exchange can no longer be voided.

ALTER TABLE public.customer_returns ADD COLUMN exchange_sale_id uuid;
ALTER TABLE public.customer_returns ADD CONSTRAINT customer_returns_exchange_sale_id_fkey
  FOREIGN KEY (store_id, exchange_sale_id) REFERENCES public.counter_sales(store_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_returns ADD CONSTRAINT customer_returns_exchange_sale_key UNIQUE (exchange_sale_id);
ALTER TABLE public.customer_returns ADD CONSTRAINT chk_customer_returns_exchange
  CHECK (exchange_sale_id IS NULL OR (status = 'posted' AND source = 'counter_sale' AND exchange_sale_id <> sale_id));

-- Same as 20261216110000, plus: the exchange sale is set once, only when a waiting return posts.
CREATE OR REPLACE FUNCTION public.trg_customer_returns_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_returns rows are never deleted' USING ERRCODE = 'ST161';
  END IF;
  IF OLD.status <> 'needs_owner' OR NEW.status NOT IN ('posted', 'rejected')
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.store_id IS DISTINCT FROM OLD.store_id
     OR NEW.return_number IS DISTINCT FROM OLD.return_number OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.sale_id IS DISTINCT FROM OLD.sale_id OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.refund_total IS DISTINCT FROM OLD.refund_total OR NEW.fee_refund IS DISTINCT FROM OLD.fee_refund
     OR NEW.order_method IS DISTINCT FROM OLD.order_method OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.request_key IS DISTINCT FROM OLD.request_key OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR OLD.exchange_sale_id IS NOT NULL THEN
    RAISE EXCEPTION 'A return is never edited; a waiting return is approved or rejected once' USING ERRCODE = 'ST161';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_customer_returns_guard() FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_counter_sale_exchange_no_void()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'voided' AND OLD.status <> 'voided'
     AND EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.exchange_sale_id = NEW.id) THEN
    RAISE EXCEPTION 'Counter sale % settled an exchange; it can no longer be voided', OLD.sale_number
      USING ERRCODE = 'ST169';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_counter_sale_exchange_no_void() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_counter_sale_exchange_no_void BEFORE UPDATE OF status ON public.counter_sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_sale_exchange_no_void();

-- What the new sale must take, per way of paying, for the return to post with no money out.
CREATE FUNCTION public.exchange_needs(p_return uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('method', s.method, 'amount', s.amount)
    ORDER BY array_position(ARRAY['debt', 'card', 'card_to_card', 'cash'], s.method)), '[]'::jsonb)
  FROM public.customer_returns r
  CROSS JOIN LATERAL public.counter_return_split(r.sale_id, r.refund_total) s
  WHERE r.id = p_return AND r.store_id = public.default_store_id() AND r.source = 'counter_sale'
$function$;
REVOKE ALL ON FUNCTION public.exchange_needs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exchange_needs(uuid) TO service_role, store_api;

CREATE FUNCTION public.post_return_by_exchange(p_return uuid, p_sale_number bigint, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_r public.customer_returns%ROWTYPE;
  v_old public.counter_sales%ROWTYPE;
  v_new public.counter_sales%ROWTYPE;
  v_need record;
  v_paid numeric(12,2);
BEGIN
  PERFORM public.assert_row_in_store('customer_returns', p_return);
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_actor AND u.store_id = v_store;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only the owner or a seller records an exchange' USING ERRCODE = 'ST162';
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return;
  IF NOT FOUND OR (v_role <> 'admin' AND v_r.created_by <> p_actor) THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_r.source <> 'counter_sale' THEN
    RAISE EXCEPTION 'Only a till return is settled by a new till sale' USING ERRCODE = 'ST180';
  END IF;
  -- Lock order as in approve_customer_return: the sale rows first (by id), then the return.
  PERFORM 1 FROM public.counter_sales cs
  WHERE cs.id IN (v_r.sale_id, (SELECT x.id FROM public.counter_sales x
                                WHERE x.store_id = v_store AND x.sale_number = p_sale_number))
  ORDER BY cs.id
  FOR UPDATE;
  SELECT cs.* INTO v_old FROM public.counter_sales cs WHERE cs.id = v_r.sale_id;
  SELECT cs.* INTO v_new FROM public.counter_sales cs WHERE cs.store_id = v_store AND cs.sale_number = p_sale_number;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale % not found', p_sale_number USING ERRCODE = 'ST180';
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return FOR UPDATE;
  IF v_r.status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Return % is not waiting for approval', v_r.return_number USING ERRCODE = 'ST163';
  END IF;
  IF v_old.status <> 'posted' THEN
    RAISE EXCEPTION 'The returned sale is %; this return can only be rejected', v_old.status USING ERRCODE = 'ST164';
  END IF;
  IF v_new.id = v_old.id OR v_new.status <> 'posted' OR v_new.created_at < v_r.created_at
     OR (v_role <> 'admin' AND v_new.cashier_id <> p_actor) THEN
    RAISE EXCEPTION 'The exchange needs a posted sale rung up after the return%',
      CASE WHEN v_role <> 'admin' THEN ' by the same seller' ELSE '' END USING ERRCODE = 'ST181';
  END IF;
  IF EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.exchange_sale_id = v_new.id)
     OR EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.sale_id = v_new.id AND r.status <> 'rejected') THEN
    RAISE EXCEPTION 'Sale % already settled an exchange or has a return', v_new.sale_number USING ERRCODE = 'ST181';
  END IF;
  FOR v_need IN SELECT s.method, s.amount FROM public.counter_return_split(v_old.id, v_r.refund_total) s LOOP
    SELECT COALESCE(sum(p.amount), 0) INTO v_paid
    FROM public.counter_sale_payments p WHERE p.sale_id = v_new.id AND p.method = v_need.method;
    IF v_paid < v_need.amount
       OR (v_need.method = 'debt' AND v_new.customer_id IS DISTINCT FROM v_old.customer_id) THEN
      RAISE EXCEPTION 'Money would go out: the new sale must take at least % AZN by %', v_need.amount,
        v_need.method || CASE WHEN v_need.method = 'debt' THEN ' for the same customer' ELSE '' END
        USING ERRCODE = 'ST182';
    END IF;
  END LOOP;
  UPDATE public.customer_returns
  SET status = 'posted', posted_at = now(), resolved_by = p_actor, resolved_at = now(), exchange_sale_id = v_new.id
  WHERE id = p_return;
  PERFORM public.customer_return_post(p_return, p_actor);
  RETURN public.customer_return_json(p_return) || jsonb_build_object('exchange_sale_number', v_new.sale_number);
END;
$function$;
REVOKE ALL ON FUNCTION public.post_return_by_exchange(uuid, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_return_by_exchange(uuid, bigint, uuid) TO service_role, store_api;
