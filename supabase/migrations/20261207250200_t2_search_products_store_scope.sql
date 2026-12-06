-- T2 PR 8c: search_products only returns the request's store (it ran as invoker, so service_role saw every store).
CREATE OR REPLACE FUNCTION public.search_products(query_text text, lang_code text DEFAULT 'az'::text)
 RETURNS TABLE(id uuid, slug text, price numeric, title text, description text, rank real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  select
    p.id,
    p.slug,
    p.price,
    pt.title,
    pt.description,
    ts_rank(p.search_vector, to_tsquery('simple', unaccent(query_text) || ':*')) as rank
  from public.products p
  join public.product_translations pt on pt.product_id = p.id and pt.lang_code = search_products.lang_code
  where p.store_id = public.current_store_id()
    and p.search_vector @@ to_tsquery('simple', unaccent(query_text) || ':*')
  order by rank desc
  limit 50;
$function$;
