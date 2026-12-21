-- Rollback of 20261221100100_rbac_store_roles.sql (#537). Not applied by any tool. Store roles exist only as copies
-- of templates; their history stays in audit_log.
DROP TABLE public.store_role_permissions;
DROP TABLE public.store_roles;
