-- Rollback of 20261221100700_team_member_functions.sql (#537). Not applied by any tool; run by hand on a branch
-- database, newest rollback first.
DROP FUNCTION public.change_team_member(uuid, uuid, text, uuid);
DROP FUNCTION public.assign_store_role(uuid, uuid, uuid);
DROP FUNCTION public.rbac_assert_team_change(uuid, uuid, text, uuid, text, uuid);
DROP FUNCTION public.rbac_member_permissions(text, uuid);
