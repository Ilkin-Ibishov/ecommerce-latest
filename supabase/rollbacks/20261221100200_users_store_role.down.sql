-- Rollback of 20261221100200_users_store_role.sql (#537). Not applied by any tool.
DROP INDEX public.users_team_idx;
DROP INDEX public.users_store_role_idx;
ALTER TABLE public.users DROP CONSTRAINT users_store_role_fkey;
ALTER TABLE public.users DROP COLUMN store_role_id;
