-- Custom store domains: proof-of-ownership token and at most one primary host per store.
-- Design note: docs/design-notes/multi-tenancy-t4-t5.md §4b.
-- Existing rows: verify_token stays NULL (platform subdomains need no proof). Each store has at most
-- one is_primary row today (sign-up inserts one), so the partial unique index applies to existing data.

ALTER TABLE public.store_domains ADD COLUMN verify_token text;

CREATE UNIQUE INDEX idx_store_domains_one_primary
  ON public.store_domains (store_id)
  WHERE is_primary;
