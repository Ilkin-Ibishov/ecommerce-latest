-- #537 F1 (docs/design-notes/rbac-v1.md §4, §5.1, §6.2; D1, D2, S12, S29–S31, S50, S51): the permission catalog and the
-- read-only role templates. Global tables (no store_id): every store reads the same 24 keys and 7 templates, and only
-- a migration changes them (D1). A store role (20261221100100) is a copy, so a later template change never touches
-- a store's roles (S12). Renaming a key: add the new key, move both join tables to it, drop the old one, in one
-- migration (§6.2); RESTRICT on the foreign keys makes a forgotten row fail.
-- Applies to an empty database and to one with data: the tables are new and seeded here.
-- Rollback: supabase/rollbacks/20261221100000_rbac_catalog.down.sql
CREATE TABLE public.permissions (
  key text PRIMARY KEY,
  module text NOT NULL,
  kind text NOT NULL,
  requires text REFERENCES public.permissions(key),
  sort_order integer NOT NULL,
  label_key text NOT NULL,
  CONSTRAINT chk_permissions_key CHECK (key ~ '^[a-z_]+\.[a-z_]+$'),
  CONSTRAINT chk_permissions_kind CHECK (kind IN ('view', 'manage', 'sensitive'))
);
CREATE TABLE public.role_templates (
  key text PRIMARY KEY,
  sort_order integer NOT NULL,
  label_key text NOT NULL,
  description_key text,
  CONSTRAINT chk_role_templates_key CHECK (key ~ '^[a-z_]+$')
);
CREATE TABLE public.role_template_permissions (
  template_key text NOT NULL REFERENCES public.role_templates(key) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE RESTRICT,
  PRIMARY KEY (template_key, permission_key)
);

ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_template_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permissions: read" ON public.permissions FOR SELECT TO authenticated, store_api USING (true);
CREATE POLICY "RoleTemplates: read" ON public.role_templates FOR SELECT TO authenticated, store_api USING (true);
CREATE POLICY "RoleTemplatePermissions: read" ON public.role_template_permissions
  FOR SELECT TO authenticated, store_api USING (true);
REVOKE ALL ON public.permissions, public.role_templates, public.role_template_permissions
  FROM anon, authenticated, store_api, service_role;
GRANT SELECT ON public.permissions, public.role_templates, public.role_template_permissions
  TO authenticated, store_api, service_role;

-- 17 module keys (view, manage) and 7 sensitive actions (§4.1, §4.2). Parents first: requires is a foreign key.
INSERT INTO public.permissions (key, module, kind, requires, sort_order, label_key) VALUES
  ('products.view',      'products',   'view',      NULL,              10,  'rbac.permission.products.view'),
  ('products.manage',    'products',   'manage',    'products.view',   20,  'rbac.permission.products.manage'),
  ('stock.view',         'stock',      'view',      NULL,              30,  'rbac.permission.stock.view'),
  ('stock.manage',       'stock',      'manage',    'stock.view',      40,  'rbac.permission.stock.manage'),
  ('counter.view',       'counter',    'view',      NULL,              50,  'rbac.permission.counter.view'),
  ('counter.manage',     'counter',    'manage',    'counter.view',    60,  'rbac.permission.counter.manage'),
  ('orders.view',        'orders',     'view',      NULL,              70,  'rbac.permission.orders.view'),
  ('orders.manage',      'orders',     'manage',    'orders.view',     80,  'rbac.permission.orders.manage'),
  ('money.view',         'money',      'view',      NULL,              90,  'rbac.permission.money.view'),
  ('money.manage',       'money',      'manage',    'money.view',      100, 'rbac.permission.money.manage'),
  ('coupons.view',       'coupons',    'view',      NULL,              110, 'rbac.permission.coupons.view'),
  ('coupons.manage',     'coupons',    'manage',    'coupons.view',    120, 'rbac.permission.coupons.manage'),
  ('storefront.view',    'storefront', 'view',      NULL,              130, 'rbac.permission.storefront.view'),
  ('storefront.manage',  'storefront', 'manage',    'storefront.view', 140, 'rbac.permission.storefront.manage'),
  ('employees.view',     'employees',  'view',      NULL,              150, 'rbac.permission.employees.view'),
  ('employees.manage',   'employees',  'manage',    'employees.view',  160, 'rbac.permission.employees.manage'),
  ('customers.view',     'customers',  'view',      NULL,              170, 'rbac.permission.customers.view'),
  ('refunds.approve',    'orders',     'sensitive', 'orders.view',     180, 'rbac.permission.refunds.approve'),
  ('money.out',          'money',      'sensitive', 'money.view',      190, 'rbac.permission.money.out'),
  ('discounts.override', 'counter',    'sensitive', 'counter.manage',  200, 'rbac.permission.discounts.override'),
  ('stock.adjust',       'stock',      'sensitive', 'stock.manage',    210, 'rbac.permission.stock.adjust'),
  ('orders.cancel',      'orders',     'sensitive', 'orders.manage',   220, 'rbac.permission.orders.cancel'),
  ('orders.delivery_fee','orders',     'sensitive', 'orders.manage',   230, 'rbac.permission.orders.delivery_fee'),
  ('reviews.moderate',   'reviews',    'sensitive', NULL,              240, 'rbac.permission.reviews.moderate');

-- The 7 templates of §5.1. Seller reproduces today's staff boundary exactly (S31).
INSERT INTO public.role_templates (key, sort_order, label_key, description_key) VALUES
  ('seller',      10, 'rbac.template.seller',      'rbac.template.seller.description'),
  ('cashier',     20, 'rbac.template.cashier',     'rbac.template.cashier.description'),
  ('order_desk',  30, 'rbac.template.order_desk',  'rbac.template.order_desk.description'),
  ('stockkeeper', 40, 'rbac.template.stockkeeper', 'rbac.template.stockkeeper.description'),
  ('marketer',    50, 'rbac.template.marketer',    'rbac.template.marketer.description'),
  ('accountant',  60, 'rbac.template.accountant',  'rbac.template.accountant.description'),
  ('manager',     70, 'rbac.template.manager',     'rbac.template.manager.description');

INSERT INTO public.role_template_permissions (template_key, permission_key)
SELECT s.template_key, t.permission_key
FROM (VALUES
  ('seller', ARRAY['stock.view','stock.manage','counter.view','counter.manage','orders.view','orders.manage',
                   'reviews.moderate']),
  ('cashier', ARRAY['stock.view','counter.view','counter.manage']),
  ('order_desk', ARRAY['products.view','stock.view','orders.view','orders.manage']),
  ('stockkeeper', ARRAY['products.view','stock.view','stock.manage','stock.adjust']),
  ('marketer', ARRAY['products.view','coupons.view','coupons.manage','storefront.view','storefront.manage',
                     'reviews.moderate']),
  ('accountant', ARRAY['counter.view','orders.view','money.view','money.manage','money.out']),
  ('manager', ARRAY['products.view','products.manage','stock.view','stock.manage','counter.view','counter.manage',
                    'orders.view','orders.manage','money.view','money.manage','coupons.view','coupons.manage',
                    'storefront.view','storefront.manage','employees.view','customers.view','refunds.approve',
                    'discounts.override','stock.adjust','orders.cancel','reviews.moderate'])
) AS s(template_key, keys)
CROSS JOIN LATERAL unnest(s.keys) AS t(permission_key);
