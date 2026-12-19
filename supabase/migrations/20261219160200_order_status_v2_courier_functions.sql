-- #493: the courier functions name the renamed status. Bodies as in the schema snapshot, changed only where noted.
-- assign_order_courier: assigning from phone_verified or preparing makes the order ready_for_dispatch; the courier may
--   still be changed in ready_for_dispatch and, before a redelivery, in delivery_failed.
-- guard_order_courier (DL023) and guard_order_reconfirm (OR008): checked on entering ready_for_dispatch, as they
--   were on entering courier_assigned. #494 moves DL023 to the move to shipped.
-- trg_users_courier_left: a courier who leaves is taken off ready, shipped and failed orders.
-- Same signatures, security and grants.

CREATE OR REPLACE FUNCTION public.assign_order_courier(p_order uuid, p_courier uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_limit numeric;
  v_debt numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_courier);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.store_id, o.status, o.courier_id, o.is_pickup INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_courier AND u.store_id = v_order.store_id;
  IF v_role IS DISTINCT FROM 'courier' THEN
    RAISE EXCEPTION 'Not a courier of this store: %', p_courier USING ERRCODE = 'DL020';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
  END IF;

  -- S7 (#345): a courier whose cash debt is over the store's limit gets no new order with cash to collect.
  IF p_courier IS DISTINCT FROM v_order.courier_id
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = p_order AND m.to_collect > 0) THEN
    SELECT s.courier_debt_limit INTO v_limit FROM public.counter_settings_effective(v_order.store_id) s;
    SELECT d.balance INTO v_debt FROM public.courier_cash_debts(v_order.store_id) d WHERE d.courier_id = p_courier;
    IF COALESCE(v_debt, 0) > COALESCE(v_limit, 200) THEN
      RAISE EXCEPTION 'This courier owes % AZN, over the store''s limit of % AZN', v_debt, COALESCE(v_limit, 200)
        USING ERRCODE = 'ST145';
    END IF;
  END IF;

  -- #493: assigning a courier still makes the order ready to go out (ready_for_dispatch). After a failed attempt the
  -- order may get another courier before it goes back out.
  IF v_order.status IN ('phone_verified'::public.order_status, 'preparing'::public.order_status) THEN
    UPDATE public.orders AS o SET courier_id = p_courier WHERE o.id = p_order;
    PERFORM 1 FROM public.set_order_status(p_order, 'ready_for_dispatch'::public.order_status, p_actor, NULL);
  ELSIF v_order.status IN ('ready_for_dispatch'::public.order_status, 'delivery_failed'::public.order_status) THEN
    UPDATE public.orders AS o SET courier_id = p_courier
    WHERE o.id = p_order AND o.courier_id IS DISTINCT FROM p_courier;
  ELSE
    RAISE EXCEPTION 'Order % is % and its courier cannot be set', p_order, v_order.status USING ERRCODE = 'DL022';
  END IF;

  RETURN jsonb_build_object(
    'old_status', v_order.status::text,
    'new_status', CASE WHEN v_order.status = 'delivery_failed'::public.order_status
                       THEN 'delivery_failed' ELSE 'ready_for_dispatch' END,
    'old_courier_id', v_order.courier_id,
    'courier_id', p_courier
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_order_courier()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- A courier written straight to the row (the owner's own table access) must still be a courier of this store.
  IF NEW.courier_id IS NOT NULL AND NEW.courier_id IS DISTINCT FROM OLD.courier_id
     AND NOT EXISTS (SELECT 1 FROM public.users AS u
                     WHERE u.id = NEW.courier_id AND u.store_id = NEW.store_id AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store: %', NEW.courier_id USING ERRCODE = 'DL020';
  END IF;
  IF NEW.status = 'ready_for_dispatch'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT NEW.is_pickup
     AND NEW.courier_id IS NULL
     AND (NEW.delivery_method_name IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.users AS u WHERE u.store_id = NEW.store_id AND u.role = 'courier')) THEN
    RAISE EXCEPTION 'Choose a courier for this delivery' USING ERRCODE = 'DL023';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_order_reconfirm()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'ready_for_dispatch'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.confirmed_total IS NOT NULL THEN
    RAISE EXCEPTION 'The customer has not confirmed the new total % yet', NEW.total_azn USING ERRCODE = 'OR008';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.trg_users_courier_left()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF OLD.role = 'courier' AND NEW.role IS DISTINCT FROM 'courier' THEN
    UPDATE public.orders AS o SET courier_id = NULL
    WHERE o.store_id = NEW.store_id AND o.courier_id = NEW.id
      AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                       'delivery_failed'::public.order_status);
  END IF;
  RETURN NEW;
END;
$function$
;
