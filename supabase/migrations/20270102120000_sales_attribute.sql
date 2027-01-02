-- #958 (docs/design-notes/earn-01.md): the sales.attribute key. Kind sensitive, module orders, requires NULL,
-- sort 250, on the manager template only. A store role is a copy of a template, so existing copies stay unchanged (S12).
-- Applies to an empty database and to one with rows: one catalog row and one manager template link are added.
-- Rollback: supabase/rollbacks/20270102120000_sales_attribute.down.sql
INSERT INTO public.permissions (key, module, kind, requires, sort_order, label_key) VALUES
  ('sales.attribute', 'orders', 'sensitive', NULL, 250, 'rbac.permission.sales.attribute');

INSERT INTO public.role_template_permissions (template_key, permission_key)
VALUES ('manager', 'sales.attribute');
