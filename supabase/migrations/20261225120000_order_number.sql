-- #715 (owner 2026-12-25, docs/rules/04-orders.md): every order gets a running number per store, from 1001, that
-- staff and customers can say on the phone ("#1001") instead of the first 8 characters of its id ("#C65753B7").
-- The id stays the order's key and stays in every link, so old links keep working.
--
-- The number comes from the store's counter (store_counters key 'order', next_store_counter), taken in the
-- BEFORE INSERT trigger: every way an order is created gets one, and a number given by the writer is replaced.
-- The counter row is locked by its upsert until the order's transaction ends, so two orders placed at the same
-- moment wait for each other and get different numbers; an order whose transaction fails gives its number back.
-- A number never changes once given (BEFORE UPDATE guard). The trigger fires always, also with triggers off
-- (session_replication_role = replica); there a restore keeps the number it brings.
--
-- Applies to an empty database and to one with rows. Existing orders are numbered per store in the order they were
-- created (created_at, then id), from 1001, and each store's counter is set to its count, so its next order takes the
-- next number. A store with no orders has no counter row; its first order makes it and takes 1001.
-- Rollback: supabase/rollbacks/20261225120000_order_number.down.sql

ALTER TABLE public.orders ADD COLUMN order_number bigint;

-- Numbering is not an edit of the order: keep updated_at as it was (the courier's 24-hour list and others read it).
ALTER TABLE public.orders DISABLE TRIGGER trg_orders_updated_at;
UPDATE public.orders o
SET order_number = n.order_number
FROM (
  SELECT x.id, 1000 + row_number() OVER (PARTITION BY x.store_id ORDER BY x.created_at, x.id) AS order_number
  FROM public.orders x
) n
WHERE o.id = n.id;
ALTER TABLE public.orders ENABLE TRIGGER trg_orders_updated_at;

INSERT INTO public.store_counters (store_id, counter_key, last_value)
SELECT o.store_id, 'order', count(*)
FROM public.orders o
GROUP BY o.store_id;

ALTER TABLE public.orders ALTER COLUMN order_number SET NOT NULL;
ALTER TABLE public.orders ADD CONSTRAINT orders_store_order_number_key UNIQUE (store_id, order_number);
ALTER TABLE public.orders ADD CONSTRAINT chk_orders_order_number CHECK (order_number > 1000);

CREATE FUNCTION public.trg_orders_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  -- A restore (session_replication_role = replica, as in a data dump) keeps the number it brings. Everything else,
  -- tests that write with triggers off included, gets the next number from the counter.
  IF TG_OP = 'INSERT' THEN
    IF NEW.order_number IS NULL OR current_setting('session_replication_role') <> 'replica' THEN
      NEW.order_number := 1000 + public.next_store_counter(NEW.store_id, 'order');
    END IF;
  ELSIF NEW.order_number IS DISTINCT FROM OLD.order_number AND current_setting('session_replication_role') <> 'replica' THEN
    RAISE EXCEPTION 'An order number never changes (order %)', OLD.id USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_orders_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_orders_number() TO service_role;

CREATE TRIGGER trg_orders_number
  BEFORE INSERT OR UPDATE OF order_number ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_orders_number();

-- It fires with session_replication_role = replica too, so an order written with triggers off still gets a number.
ALTER TABLE public.orders ENABLE ALWAYS TRIGGER trg_orders_number;
