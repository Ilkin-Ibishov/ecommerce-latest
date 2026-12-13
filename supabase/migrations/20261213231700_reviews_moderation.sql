-- S12: reviews with approval (docs/rules/10-customers-and-their-data.md). A review is held until the owner approves or
-- hides it, and is never edited. moderated_at NULL means "waiting"; approved true is shown, approved false with a
-- moderation time is hidden. Existing approved rows count as moderated at their creation time; unapproved ones stay
-- waiting. One review per customer per product: older duplicates are removed first, keeping an approved review, else the
-- oldest (the test project held 0 reviews on 2026-12-13).
ALTER TABLE public.comments
  ADD COLUMN moderated_at timestamp with time zone,
  ADD COLUMN moderated_by uuid;

UPDATE public.comments SET moderated_at = created_at WHERE approved;

DELETE FROM public.comments c
USING (
  SELECT id, row_number() OVER (
    PARTITION BY store_id, user_id, product_id ORDER BY approved DESC, created_at, id
  ) AS rn
  FROM public.comments
) d
WHERE c.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX comments_one_per_customer_product ON public.comments (store_id, user_id, product_id);
CREATE INDEX comments_store_waiting_idx ON public.comments (store_id, created_at) WHERE moderated_at IS NULL;
