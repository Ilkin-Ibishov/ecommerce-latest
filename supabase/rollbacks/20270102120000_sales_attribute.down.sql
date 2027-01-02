-- Rollback of 20270102120000_sales_attribute.sql. Not applied by any tool.
-- Fails if a store role copy already holds the key (ON DELETE RESTRICT).
DELETE FROM public.role_template_permissions
WHERE template_key = 'manager' AND permission_key = 'sales.attribute';

DELETE FROM public.permissions WHERE key = 'sales.attribute';
