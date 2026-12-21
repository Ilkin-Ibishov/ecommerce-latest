-- Rollback of 20261221100600_store_role_functions.sql (#537). Not applied by any tool.
DROP FUNCTION public.delete_store_role(uuid, uuid);
DROP FUNCTION public.save_store_role(uuid, uuid, text, text, text[]);
DROP FUNCTION public.create_store_role(uuid, text, text, text, uuid);
DROP FUNCTION public.rbac_require_owner(uuid);
