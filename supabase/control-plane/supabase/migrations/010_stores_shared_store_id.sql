-- CONTROL_PLANE DATABASE ONLY. Links a registry row to a store of the shared store database.
-- Design note: docs/design-notes/multi-tenancy-t4-t5.md §4. Existing rows keep NULL (one-instance stores);
-- the unique index allows many NULLs and one registry row per shared store.

ALTER TABLE public.stores ADD COLUMN shared_store_id uuid;

CREATE UNIQUE INDEX stores_shared_store_id_uniq ON public.stores (shared_store_id);
