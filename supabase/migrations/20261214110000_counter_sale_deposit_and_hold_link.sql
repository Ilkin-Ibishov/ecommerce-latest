-- S4 WP2 (design note docs/archive/design-notes/s4-stock-flows.md §2, rule §5): a hold pick-up becomes a till sale at the
-- agreed price. The deposit the customer paid before counts toward that price but is not money of the pick-up day,
-- so the sale records it as deposit_amount and its payment rows hold only what was paid at pick-up:
-- payments + deposit_amount = total_amount, with no payment row when the deposit covers the whole price.
-- A fulfilled hold links to the sale that collected it.
-- Existing rows: every sale gets deposit_amount 0, so its payments already equal its total; existing holds stay
-- unlinked (old pick-ups have no sale). An empty database gets the columns and the checks only.

ALTER TABLE public.counter_sales
  ADD COLUMN deposit_amount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.counter_sales
  ADD CONSTRAINT chk_counter_sale_deposit CHECK (deposit_amount >= 0 AND deposit_amount <= total_amount);

ALTER TABLE public.reservations
  ADD COLUMN counter_sale_id uuid;
ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_counter_sale_id_fkey FOREIGN KEY (store_id, counter_sale_id)
    REFERENCES public.counter_sales (store_id, id) ON DELETE RESTRICT;
ALTER TABLE public.reservations
  ADD CONSTRAINT chk_reservation_sale_when_fulfilled CHECK (counter_sale_id IS NULL OR status = 'fulfilled');
-- One hold per sale, and the foreign key's lookup index.
CREATE UNIQUE INDEX idx_reservations_counter_sale ON public.reservations (counter_sale_id)
  WHERE counter_sale_id IS NOT NULL;

-- The two deferred payment checks (remote schema 20261130061537, search_path pinned in 20261206160000) now add the
-- deposit. A sale with no payment row is still refused unless its deposit covers it.
CREATE OR REPLACE FUNCTION public.chk_counter_sale_payments_sum()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_sale_id uuid;
  v_expected numeric(12,2);
  v_deposit numeric(12,2);
  v_actual numeric(12,2);
  v_count integer;
BEGIN
  v_sale_id := COALESCE(NEW.sale_id, OLD.sale_id);

  SELECT total_amount, deposit_amount INTO v_expected, v_deposit
  FROM public.counter_sales
  WHERE id = v_sale_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(sum(amount), 0), count(*) INTO v_actual, v_count
  FROM public.counter_sale_payments
  WHERE sale_id = v_sale_id;

  IF (v_count = 0 AND v_deposit = 0) OR v_actual + v_deposit <> v_expected THEN
    RAISE EXCEPTION 'Counter sale % payment sum (%) plus deposit (%) does not match sale total (%)',
      v_sale_id, v_actual, v_deposit, v_expected USING ERRCODE = 'ST027';
  END IF;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chk_counter_sales_has_payments()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_actual numeric(12,2);
  v_count integer;
BEGIN
  SELECT COALESCE(sum(amount), 0), count(*) INTO v_actual, v_count
  FROM public.counter_sale_payments
  WHERE sale_id = NEW.id;

  IF (v_count = 0 AND NEW.deposit_amount = 0) OR v_actual + NEW.deposit_amount <> NEW.total_amount THEN
    RAISE EXCEPTION 'Counter sale % requires payment rows plus deposit % summing to total % (found % rows summing to %)',
      NEW.id, NEW.deposit_amount, NEW.total_amount, v_count, v_actual USING ERRCODE = 'ST027';
  END IF;

  RETURN NULL;
END;
$function$;
