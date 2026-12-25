-- #653 (owner, Kim nə etdi audit 2026-12-24): three actions that never reached the store's log now write a line in
-- the same transaction as the change, so the line cannot be lost (#656):
--   * an order's delivery address changed: change_order_address already keeps old and new in order_address_changes;
--   * an order's delivery window set or changed: set_order_delivery_window keeps them in order_window_changes;
--   * a till sale with a discount or a price below list (owner decision 2026-12-24: only these, not every sale).
-- The first two are AFTER INSERT triggers on the history tables. The sale is a deferred constraint trigger on
-- counter_sales, because post_counter_sale writes the lines after the sale row; at commit all lines are there.
-- audit_jsonb_changes(old, new) keeps only the keys whose value changed, as { key: [old, new] } (the #651 shape).
-- Applies to an empty database and to one with rows: functions and triggers only, no row is changed.
-- Rollback: supabase/rollbacks/20261224100400_audit_missing_actions.down.sql

CREATE FUNCTION public.audit_jsonb_changes(p_old jsonb, p_new jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(jsonb_object_agg(k.key, jsonb_build_array(p_old -> k.key, p_new -> k.key)), '{}'::jsonb)
  FROM (SELECT jsonb_object_keys(COALESCE(p_old, '{}'::jsonb) || COALESCE(p_new, '{}'::jsonb)) AS key) k
  WHERE (p_old -> k.key) IS DISTINCT FROM (p_new -> k.key)
$$;

CREATE FUNCTION public.audit_order_address_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (NEW.store_id, NEW.changed_by, 'change_order_address', 'order', NEW.order_id,
          jsonb_strip_nulls(jsonb_build_object(
            'changes', public.audit_jsonb_changes(NEW.old_value, NEW.new_value),
            'reason', NEW.reason,
            'by', NEW.kind)));
  RETURN NULL;
END;
$$;

CREATE TRIGGER audit_order_address_change
  AFTER INSERT ON public.order_address_changes
  FOR EACH ROW EXECUTE FUNCTION public.audit_order_address_change();

CREATE FUNCTION public.audit_order_window_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (NEW.store_id, NEW.changed_by, 'set_order_delivery_window', 'order', NEW.order_id,
          jsonb_build_object('changes', public.audit_jsonb_changes(NEW.old_value, NEW.new_value)));
  RETURN NULL;
END;
$$;

CREATE TRIGGER audit_order_window_change
  AFTER INSERT ON public.order_window_changes
  FOR EACH ROW EXECUTE FUNCTION public.audit_order_window_change();

-- A sale whose lines carry a discount or a price below list, or a sale discount, gets one line: amounts, the
-- seller, how many lines and the list total, so the owner sees who gave how much off.
CREATE FUNCTION public.audit_discounted_counter_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_line_discount numeric;
  v_below_list numeric;
  v_lines integer;
  v_list_total numeric;
BEGIN
  SELECT COALESCE(sum(l.line_discount), 0),
         COALESCE(sum(GREATEST(l.list_unit_price - l.charged_unit_price, 0) * l.quantity), 0),
         count(*) FILTER (WHERE l.line_discount > 0 OR l.charged_unit_price < l.list_unit_price),
         COALESCE(sum(l.list_unit_price * l.quantity), 0)
  INTO v_line_discount, v_below_list, v_lines, v_list_total
  FROM public.counter_sale_lines l
  WHERE l.store_id = NEW.store_id AND l.sale_id = NEW.id;

  IF NEW.owner_discount > 0 OR v_line_discount > 0 OR v_below_list > 0 THEN
    INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
    VALUES (NEW.store_id, NEW.cashier_id, 'discounted_counter_sale', 'counter_sale', NEW.id,
            jsonb_build_object(
              'cashier_id', NEW.cashier_id,
              'sale_discount', NEW.owner_discount,
              'line_discount', v_line_discount,
              'below_list', v_below_list,
              'discounted_lines', v_lines,
              'list_total', v_list_total,
              'total', NEW.total_amount,
              'status', NEW.status));
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER audit_discounted_counter_sale
  AFTER INSERT ON public.counter_sales DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.audit_discounted_counter_sale();

REVOKE ALL ON FUNCTION public.audit_order_address_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_order_window_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_discounted_counter_sale() FROM PUBLIC, anon, authenticated;
