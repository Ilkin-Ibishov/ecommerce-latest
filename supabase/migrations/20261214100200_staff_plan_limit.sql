-- S15 (#325): a user who becomes a seller or courier is refused (ST152) when the store's staff seats are full.
-- The owner (admin) takes no seat, and moving between seller and courier keeps the seat. Same per-store advisory
-- lock and limit table as products.

CREATE FUNCTION public.trg_enforce_staff_plan_limit() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_count integer;
BEGIN
  IF NEW.store_id IS NULL OR NEW.role NOT IN ('staff', 'courier') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.role IN ('staff', 'courier') THEN
    RETURN NEW;
  END IF;
  SELECT l.staff INTO v_limit FROM public.store_plan_limits l WHERE l.store_id = NEW.store_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('plan_limit:staff:' || NEW.store_id::text, 0));
  SELECT count(*) INTO v_count
    FROM public.users u
    WHERE u.store_id = NEW.store_id AND u.role IN ('staff', 'courier') AND u.id <> NEW.id;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'plan_limit_reached' USING ERRCODE = 'ST152', DETAIL = 'staff_seats';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_enforce_staff_plan_limit() FROM PUBLIC, anon, authenticated;

-- Named to sort after trg_users_store_api_guard (Postgres runs BEFORE triggers by name).
CREATE TRIGGER trg_users_zz_staff_plan_limit
  BEFORE INSERT OR UPDATE OF role ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_staff_plan_limit();
