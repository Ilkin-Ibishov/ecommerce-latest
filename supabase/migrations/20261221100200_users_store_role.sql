-- #537 F1 (docs/design-notes/rbac-v1.md §6.4; D4, S32, O5): a seller's store role. One column, so one role per
-- employee is a property of the schema. The composite foreign key keeps the role in the member's own store, and
-- ON DELETE RESTRICT refuses to delete a role that still has members (S15). The browser cannot write this column:
-- authenticated has column UPDATE on users.full_name and users.default_address only.
-- The invariant "(role = 'staff') = (store_role_id IS NOT NULL)" is added after the backfill, in 20261221100400.
-- Applies to an empty database and to one with data: the column starts NULL everywhere.
-- Rollback: supabase/rollbacks/20261221100200_users_store_role.down.sql
ALTER TABLE public.users ADD COLUMN store_role_id uuid;
ALTER TABLE public.users ADD CONSTRAINT users_store_role_fkey
  FOREIGN KEY (store_id, store_role_id) REFERENCES public.store_roles(store_id, id) ON DELETE RESTRICT;
CREATE INDEX users_store_role_idx ON public.users (store_id, store_role_id) WHERE store_role_id IS NOT NULL;
CREATE INDEX users_team_idx ON public.users (store_id, role) WHERE role IN ('admin', 'staff', 'courier');
