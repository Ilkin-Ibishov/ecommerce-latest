-- #673: the shop window search finds a product whatever letters the customer types, like the till's search (counter_lookup).
-- Before: the query went through unaccent() but the stored search_vector did not, so "şam" became "sam" and missed "şam";
-- unaccent() leaves ə as it is, so "hediyye" missed "hədiyyə"; and a query of two words made to_tsquery fail, so the page
-- fell back to one ilike on the whole phrase.
-- Now:
--   * capitals and Azerbaijani letters do not matter: "hediyye qutusu" finds "Qızılı Premium Hədiyyə Qutusu";
--   * every typed word must appear in a title, a description (any language) or the brand, in any order and inside a word;
--   * a product whose title in the asked language holds every word comes first, then by title.
-- Same signature, return columns, search_path and grants as 20261207250200_t2_search_products_store_scope.sql, which this
-- replaces; still reads only current_store_id(). Changes no data: the same on an empty database and on one with rows.
-- search_vector and its trigger stay; nothing reads them after this.
-- Rollback: supabase/rollbacks/20261224120000_search_products_az_letters.down.sql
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
