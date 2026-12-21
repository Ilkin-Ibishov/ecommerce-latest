-- Rollback of 20261221100300_rbac_permission_checks.sql (#537). Not applied by any tool.
DROP POLICY "StoreRolePermissions: team read" ON public.store_role_permissions;
DROP POLICY "StoreRoles: team read" ON public.store_roles;
DROP FUNCTION public.require_permission(uuid, text[]);
DROP FUNCTION public.get_team_access(uuid);
DROP FUNCTION public.has_my_permission(text);
DROP FUNCTION public.has_permission(uuid, text);
