-- S13 gift boxes (design note §Reservation of parts): a batch reserves its stocked parts through reservations rows of
-- hold_type 'assembly', so every place that counts active reservations (availability at the till and online,
-- signals, the holds warning) counts them without change. Such a row has no customer and no price, names its batch,
-- never shows in the holds list (reservations_view), and is changed only by the batch functions, which set
-- app.assembly_write (ST138 otherwise). Existing rows keep their hold types and pass the new checks unchanged: the
-- same on an empty database and on one with rows.
ALTER TABLE public.reservations
  ADD COLUMN assembly_batch_id uuid,
  ADD CONSTRAINT reservations_assembly_batch_fkey FOREIGN KEY (store_id, assembly_batch_id)
    REFERENCES public.assembly_batches(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_reservations_assembly_batch CHECK ((hold_type = 'assembly') = (assembly_batch_id IS NOT NULL));
CREATE INDEX idx_reservations_assembly_batch ON public.reservations (store_id, assembly_batch_id)
  WHERE assembly_batch_id IS NOT NULL;

ALTER TABLE public.reservations DROP CONSTRAINT reservations_hold_type_check;
ALTER TABLE public.reservations ADD CONSTRAINT reservations_hold_type_check
  CHECK (hold_type = ANY (ARRAY['deposit'::text, 'order_hold'::text, 'cart_hold'::text, 'assembly'::text]));
ALTER TABLE public.reservations DROP CONSTRAINT reservations_customer_name_check;
ALTER TABLE public.reservations ADD CONSTRAINT reservations_customer_name_check
  CHECK (hold_type = 'assembly' OR char_length(TRIM(BOTH FROM customer_name)) > 0);
ALTER TABLE public.reservations DROP CONSTRAINT reservations_customer_phone_check;
ALTER TABLE public.reservations ADD CONSTRAINT reservations_customer_phone_check
  CHECK (hold_type = 'assembly' OR char_length(TRIM(BOTH FROM customer_phone)) > 0);

CREATE FUNCTION public.trg_guard_assembly_reservation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF (CASE WHEN TG_OP = 'INSERT' THEN NEW.hold_type ELSE OLD.hold_type END) = 'assembly'
     OR (TG_OP = 'UPDATE' AND NEW.hold_type = 'assembly') THEN
    IF current_setting('app.assembly_write', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Parts reserved for a gift box batch change only through the batch' USING ERRCODE = 'ST138';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_guard_assembly_reservation() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_reservations_guard_assembly BEFORE INSERT OR UPDATE OR DELETE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_assembly_reservation();

CREATE OR REPLACE VIEW public.reservations_view WITH (security_invoker = true) AS
 SELECT id,
    reservation_number,
    variant_id,
    quantity,
    customer_name,
    customer_phone,
    hold_type,
    status,
        CASE
            WHEN ((status = 'active'::text) AND (expires_at IS NOT NULL) AND (expires_at < now())) THEN 'expired'::text
            ELSE status
        END AS effective_status,
    agreed_price,
    paid_amount,
    notes,
    expires_at,
    created_by,
    fulfilled_by,
    fulfilled_at,
    released_by,
    released_at,
    release_reason,
    created_at,
    updated_at,
    store_id
   FROM public.reservations r
  WHERE r.hold_type <> 'assembly';
