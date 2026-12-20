-- Rollback of 20261221100400_rbac_default_role.sql (#537). Not applied by any tool. Sellers keep users.role = 'staff';
-- their store_role_id is cleared by the column drop of the next rollback.
ALTER TABLE public.users DROP CONSTRAINT users_store_role_matches_role;
DROP TRIGGER trg_users_store_role_sync ON public.users;
DROP FUNCTION public.trg_users_store_role_sync();
DROP FUNCTION public.ensure_default_store_role(uuid);
