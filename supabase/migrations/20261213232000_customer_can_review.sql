-- S12: may this customer review this product? Returns 'ok', 'no_delivered_order' or 'already_reviewed'
-- (docs/rules/10-customers-and-their-data.md). A delivered order of this store whose lines name the product, directly
-- or through one of its variants, makes a customer eligible. Scoped to the request's store explicitly, because the
-- service-role client does not go through RLS.
CREATE FUNCTION public.customer_can_review(p_user_id uuid, p_product_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when exists (
      select 1 from public.comments cm
      where cm.store_id = public.current_store_id() and cm.user_id = p_user_id and cm.product_id = p_product_id
    ) then 'already_reviewed'
    when exists (
      select 1
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.store_id = o.store_id
      left join public.product_variants pv on pv.id = oi.variant_id and pv.store_id = oi.store_id
      where o.store_id = public.current_store_id()
        and o.user_id = p_user_id
        and o.status = 'delivered'::public.order_status
        and (oi.product_id = p_product_id or pv.product_id = p_product_id)
    ) then 'ok'
    else 'no_delivered_order'
  end
$function$;

REVOKE ALL ON FUNCTION public.customer_can_review(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_can_review(uuid, uuid) TO service_role, store_api;
