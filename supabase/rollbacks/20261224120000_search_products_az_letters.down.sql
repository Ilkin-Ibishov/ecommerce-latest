-- Rollback of 20261224120000_search_products_az_letters.sql: the definition from 20261207250200_t2_search_products_store_scope.sql.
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
