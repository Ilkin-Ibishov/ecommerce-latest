-- #287 G1 (docs/design-notes/gift-flow-287.md): an order sent as a gift. One row per gift order holds who receives
-- it, the card and who pays. The buyer stays on the order (customer_name / customer_phone) and the recipient's address
-- is the order's own delivery address. Only place_recipient_order writes it, in the same transaction as the order. A row
-- is never changed or deleted by hand: it is part of the order. Starts empty.
CREATE TABLE public.order_recipients (
  order_id uuid PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  recipient_name text NOT NULL CHECK (char_length(btrim(recipient_name)) BETWEEN 1 AND 120),
  recipient_phone text NOT NULL CHECK (char_length(btrim(recipient_phone)) BETWEEN 7 AND 20),
  card_text text CHECK (card_text IS NULL OR char_length(card_text) <= 150),
  card_from text CHECK (card_from IS NULL OR char_length(card_from) <= 60),
  hide_prices boolean NOT NULL DEFAULT true,
  payer text NOT NULL DEFAULT 'sender' CHECK (payer IN ('sender', 'recipient')),
  call_first text NOT NULL DEFAULT 'sender' CHECK (call_first IN ('sender', 'recipient')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The recipient who pays at the door sees the total, so the prices cannot be hidden.
  CONSTRAINT chk_order_recipients_pays_sees_price CHECK (payer = 'sender' OR NOT hide_prices),
  CONSTRAINT order_recipients_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_order_recipients_store ON public.order_recipients (store_id, created_at);

CREATE FUNCTION public.trg_order_recipients_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_recipients rows are written once, with the order' USING ERRCODE = 'OR025';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_recipients_guard() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_recipients FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_recipients TO authenticated, store_api;
GRANT ALL ON TABLE public.order_recipients TO service_role;
CREATE POLICY "OrderRecipients: team read" ON public.order_recipients
  FOR SELECT TO authenticated USING ((SELECT public.has_my_permission('orders.view')));
CREATE POLICY store_api_scope ON public.order_recipients
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_recipients AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
-- UPDATE only: the row goes with its order when the order is deleted (FK cascade).
CREATE TRIGGER trg_order_recipients_guard BEFORE UPDATE ON public.order_recipients
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_recipients_guard();
CREATE TRIGGER trg_order_recipients_guard_store_id BEFORE UPDATE ON public.order_recipients
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_recipients_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_recipients
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- The module's two switches in store_settings, both off unless the owner turns them on.
CREATE FUNCTION public.recipient_orders_enabled(p_store uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.store_settings AS s
                 WHERE s.store_id = p_store AND s.key = 'recipient_orders_enabled' AND s.value = 'true');
$function$;

CREATE FUNCTION public.recipient_pays_enabled(p_store uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.store_settings AS s
                 WHERE s.store_id = p_store AND s.key = 'recipient_pays_enabled' AND s.value = 'true');
$function$;
REVOKE ALL ON FUNCTION public.recipient_orders_enabled(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recipient_pays_enabled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recipient_orders_enabled(uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.recipient_pays_enabled(uuid) TO service_role, store_api;

-- A sender-paid gift goes on the way, or is handed over, only once nothing is left to collect: the recipient must
-- not be asked for money. Advance payment is the usual card-to-card transfer (order_transfers).
CREATE FUNCTION public.guard_recipient_order_prepaid()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status IN ('shipped'::public.order_status, 'delivered'::public.order_status)
     AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.order_recipients AS g WHERE g.order_id = NEW.id AND g.payer = 'sender')
     AND EXISTS (SELECT 1 FROM public.order_marks AS m WHERE m.order_id = NEW.id AND m.to_collect > 0) THEN
    RAISE EXCEPTION 'A gift the sender pays for goes out only once it is paid in full' USING ERRCODE = 'OR026';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_recipient_order_prepaid() FROM PUBLIC, anon, authenticated, store_api;
CREATE TRIGGER trg_orders_recipient_prepaid_guard BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_recipient_order_prepaid();
