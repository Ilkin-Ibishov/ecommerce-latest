-- #959 (docs/design-notes/earn-02.md): seller columns.
-- counter_sales.seller_id is added nullable and backfilled from cashier_id. orders.seller_id is added nullable
-- and backfilled from entered_by. Storefront orders stay null. NOT NULL on counter_sales waits until the till
-- inserts write seller_id.
-- A before-insert fill sets seller_id from cashier_id when a direct insert leaves it null, so existing tests
-- that insert counter_sales keep working. A chosen seller already on the row is kept.
-- Applies to an empty database and to one with rows.
-- Rollback: supabase/rollbacks/20270102130000_earn_seller_columns.down.sql

ALTER TABLE public.counter_sales ADD COLUMN seller_id uuid;
UPDATE public.counter_sales SET seller_id = cashier_id WHERE seller_id IS NULL;
ALTER TABLE public.counter_sales
  ADD CONSTRAINT counter_sales_seller_id_fkey FOREIGN KEY (store_id, seller_id)
  REFERENCES public.users(store_id, id) ON DELETE RESTRICT;

ALTER TABLE public.orders ADD COLUMN seller_id uuid;
UPDATE public.orders SET seller_id = entered_by WHERE seller_id IS NULL AND entered_by IS NOT NULL;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_seller_id_fkey FOREIGN KEY (store_id, seller_id)
  REFERENCES public.users(store_id, id) ON DELETE RESTRICT;

CREATE FUNCTION public.trg_counter_sales_seller_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.seller_id IS NULL THEN
    NEW.seller_id := NEW.cashier_id;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_counter_sales_seller_default() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_counter_sales_seller_default
  BEFORE INSERT ON public.counter_sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_sales_seller_default();
