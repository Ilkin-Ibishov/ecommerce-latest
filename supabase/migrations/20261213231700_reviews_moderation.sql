-- S12: reviews with approval (docs/rules/10-customers-and-their-data.md). A review is held until the owner approves or
-- hides it, and is never edited. moderated_at NULL means "waiting"; approved true is shown, approved false with a
-- moderation time is hidden. Existing approved rows count as moderated at their creation time; unapproved ones stay
-- waiting. One review per customer per product (the test project held 0 reviews on 2026-12-13, so no duplicates).
ALTER TABLE public.comments
  ADD COLUMN moderated_at timestamp with time zone,
  ADD COLUMN moderated_by uuid;

UPDATE public.comments SET moderated_at = created_at WHERE approved;

CREATE UNIQUE INDEX comments_one_per_customer_product ON public.comments (store_id, user_id, product_id);
CREATE INDEX comments_store_waiting_idx ON public.comments (store_id, created_at) WHERE moderated_at IS NULL;
