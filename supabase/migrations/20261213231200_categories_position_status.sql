-- S12 (docs/tasks/s12-catalog-backend.md): category order, status and old links (design note
-- categories-and-delivery-methods.md §2 rules 5-7). Existing rows keep today's alphabetical order within each parent
-- (position 0, 1, 2 ... by slug), stay active and have no old links. An empty database gets only the columns.
ALTER TABLE public.categories
  ADD COLUMN position integer NOT NULL DEFAULT 0,
  ADD COLUMN is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN previous_slugs text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.categories
  ADD CONSTRAINT categories_position_check CHECK (position >= 0);

UPDATE public.categories c
SET position = o.rn - 1
FROM (
  SELECT x.id, row_number() OVER (PARTITION BY x.store_id, x.parent_id ORDER BY x.slug, x.id) AS rn
  FROM public.categories x
) o
WHERE o.id = c.id;

CREATE INDEX categories_store_parent_position_idx ON public.categories (store_id, parent_id, position);
CREATE INDEX categories_previous_slugs_idx ON public.categories USING gin (previous_slugs);
