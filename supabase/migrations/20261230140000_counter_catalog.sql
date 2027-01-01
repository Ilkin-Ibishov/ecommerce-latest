-- TILL-1 (docs/tasks/till-1-left-menu.md, docs/design-notes/till1-left-menu.md): the till's left menu and its lists.
-- counter_lookup answers by text or by product id only, so the till had no way to show "the products of a category".
-- One read gives the whole sellable catalogue of the caller's store in one answer; the page filters it in memory
-- (shops hold hundreds of SKUs, AGENTS.md). No cost fields.
--
-- - categories: main categories (parent_id null) that hold at least one sellable product, directly or through a
--   subcategory, in the shop's own order. A category switched off for the online shop is still listed: a hidden
--   product is still sold at the till (rule Q11).
-- - products: every product that is not archived and has at least one variant that is not archived, as
--   counter_lookup finds them. category_ids are the main categories the product falls under; empty means
--   "Kateqoriyasız". available is null when a variant does not track stock.
--
-- New function only: same STABLE, search_path and grants as counter_lookup (20261222110000_counter_lookup.sql).
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261229120000_counter_catalog.down.sql
CREATE FUNCTION public.counter_catalog()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH RECURSIVE
  store AS (SELECT public.default_store_id() AS id),
  -- Every category with the main category it falls under.
  tree AS (
    SELECT c.id, c.id AS root_id
    FROM public.categories c, store s
    WHERE c.store_id = s.id AND c.parent_id IS NULL
    UNION ALL
    SELECT c.id, t.root_id
    FROM public.categories c
    JOIN tree t ON c.parent_id = t.id
    JOIN store s ON c.store_id = s.id
  ),
  variants AS (
    SELECT v.product_id,
           min(v.price) AS price_min,
           max(v.price) AS price_max,
           count(*) AS variant_count,
           CASE WHEN bool_or(a.available_quantity IS NULL) THEN NULL ELSE sum(a.available_quantity) END AS available
    FROM public.product_variants v
    JOIN store s ON v.store_id = s.id
    JOIN public.product_variant_availability a ON a.variant_id = v.id
    WHERE v.archived_at IS NULL
    GROUP BY v.product_id
  ),
  sellable AS (
    SELECT p.id,
           COALESCE((SELECT t.title FROM public.product_translations t
                     WHERE t.store_id = p.store_id AND t.product_id = p.id
                     ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), p.sku, '') AS title,
           vs.price_min, vs.price_max, vs.variant_count, vs.available,
           COALESCE((SELECT array_agg(DISTINCT tr.root_id)
                     FROM public.product_categories pc
                     JOIN tree tr ON tr.id = pc.category_id
                     WHERE pc.store_id = p.store_id AND pc.product_id = p.id), '{}'::uuid[]) AS category_ids
    FROM public.products p
    JOIN store s ON p.store_id = s.id
    JOIN variants vs ON vs.product_id = p.id
    WHERE p.status <> 'archived'
  )
  SELECT jsonb_build_object(
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) ORDER BY c.position, c.title, c.id)
      FROM (
        SELECT c.id, c.position,
               COALESCE((SELECT ct.title FROM public.category_translations ct
                         WHERE ct.store_id = c.store_id AND ct.category_id = c.id
                         ORDER BY (ct.lang_code = 'az') DESC, ct.lang_code LIMIT 1), c.slug) AS title
        FROM public.categories c
        JOIN store s ON c.store_id = s.id
        WHERE c.parent_id IS NULL
          AND EXISTS (SELECT 1 FROM sellable sp WHERE c.id = ANY (sp.category_ids))
      ) c), '[]'::jsonb),
    'products', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'product_id', sp.id,
          'title', sp.title,
          'price_min', sp.price_min,
          'price_max', sp.price_max,
          'available', sp.available,
          'variant_count', sp.variant_count,
          'category_ids', to_jsonb(sp.category_ids)
        ) ORDER BY lower(sp.title), sp.id)
      FROM sellable sp), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.counter_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.counter_catalog() TO service_role, store_api;
