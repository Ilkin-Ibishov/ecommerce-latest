-- S12b: every product belongs to one category, main or sub (design note categories-and-delivery-methods.md §2
-- rule 2, owner 2026-12-10). A product linked to several keeps one: a subcategory before a main category (the more
-- exact place), then the lower position, then the slug (docs/decisions.md, S12b). The test project held 3 such
-- products on 2026-12-13. Products without a category stay allowed until the owner assigns them.
DELETE FROM public.product_categories pc
USING (
  SELECT l.store_id, l.product_id, l.category_id,
         row_number() OVER (
           PARTITION BY l.store_id, l.product_id
           ORDER BY (c.parent_id IS NULL), c.position, c.slug, c.id
         ) AS rn
  FROM public.product_categories l
  JOIN public.categories c ON c.store_id = l.store_id AND c.id = l.category_id
) ranked
WHERE pc.store_id = ranked.store_id
  AND pc.product_id = ranked.product_id
  AND pc.category_id = ranked.category_id
  AND ranked.rn > 1;

CREATE UNIQUE INDEX product_categories_one_per_product ON public.product_categories (store_id, product_id);
