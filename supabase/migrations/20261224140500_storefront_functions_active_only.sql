-- #658: the shop window's search and its category counts leave out hidden and archived products.
-- search_products is SECURITY INVOKER, so for a visitor the products read policy already does this; the explicit
-- filter keeps the same answer for a signed-in team member and for the API (store_api reads every product).
-- category_product_counts runs as the API (store_api), which RLS does not filter by status, so it needs the filter.
-- Each starts from its latest definition (search_products: 20261224120000_search_products_az_letters.sql;
-- category_product_counts: 20261213232100_category_product_counts.sql); only the status predicate is new. Signatures,
-- return columns, search_path and grants are unchanged. No data changes: same on an empty database and with rows.
-- Rollback: supabase/rollbacks/20261224140500_storefront_functions_active_only.down.sql
CREATE OR REPLACE FUNCTION public.search_products(query_text text, lang_code text DEFAULT 'az'::text)
 RETURNS TABLE(id uuid, slug text, price numeric, title text, description text, rank real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  -- Letters folded before lower(), so I, İ, ı and i are one letter in any database locale (as in counter_lookup).
  with words as (
    select array_agg('%' || w || '%') as patterns
    from regexp_split_to_table(
      regexp_replace(lower(translate(btrim(coalesce(query_text, '')), 'ƏəIİıŞşÇçÖöÜüĞğЁё', 'eeiiissccoouuggее')),
                     '([\\%_])', '\\\1', 'g'),
      '\s+') as w
    where w <> ''
  ),
  candidates as (
    select
      p.id,
      p.slug,
      p.price,
      pt.title,
      pt.description,
      lower(translate(pt.title, 'ƏəIİıŞşÇçÖöÜüĞğЁё', 'eeiiissccoouuggее')) as own_title,
      lower(translate(concat_ws(' ', p.brand,
        (select string_agg(concat_ws(' ', t.title, t.description), ' ')
         from public.product_translations t
         where t.product_id = p.id)), 'ƏəIİıŞşÇçÖöÜüĞğЁё', 'eeiiissccoouuggее')) as haystack
    from public.products p
    join public.product_translations pt on pt.product_id = p.id and pt.lang_code = search_products.lang_code
    where p.store_id = public.current_store_id()
      and p.status = 'active'
  )
  select
    c.id,
    c.slug,
    c.price,
    c.title,
    c.description,
    (case when c.own_title like all (w.patterns) then 2 else 1 end)::real as rank
  from candidates c
  cross join words w
  where w.patterns is not null
    and c.haystack like all (w.patterns)
  order by rank desc, c.title, c.id
  limit 50;
$function$;

CREATE OR REPLACE FUNCTION public.category_product_counts()
 RETURNS TABLE(category_id uuid, product_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.id, count(distinct pc.product_id)
  from public.categories c
  join public.categories m
    on m.store_id = c.store_id and (m.id = c.id or (m.parent_id = c.id and m.is_active))
  join public.product_categories pc on pc.store_id = m.store_id and pc.category_id = m.id
  join public.products p on p.store_id = pc.store_id and p.id = pc.product_id and p.price > 0
    and p.status = 'active'
  where c.store_id = public.current_store_id()
  group by c.id
$function$;
