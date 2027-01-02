-- #537 (docs/design-notes/rbac-v1.md §4, §5.1, §6.2, §15.3 item 1): the permission keys, the 7 templates and their
-- rules: every template is closed under requires, Seller is exactly today's seller boundary, and nobody but a
-- migration writes the catalog. The TypeScript list (lib/common/src/permissions.ts) is compared in
-- tests/unit/rbac-permissions.test.ts. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select is((select count(*)::int from public.permissions), 25, '25 permission keys');
select is((select count(*)::int from public.permissions where kind in ('view', 'manage')), 17, '17 module keys');
select is((select count(*)::int from public.permissions where kind = 'sensitive'), 8, '8 sensitive actions');
select is_empty($$select p.key from public.permissions p join public.permissions r on r.key = p.requires
  where p.kind = 'manage' and (r.module <> p.module or r.kind <> 'view')$$, 'a manage key requires its own module view');
select is((select array_agg(key order by sort_order) from public.role_templates),
  array['seller','cashier','order_desk','stockkeeper','marketer','accountant','manager'], 'the 7 templates in order');
select is_empty($$select tp.template_key, tp.permission_key from public.role_template_permissions tp
  join public.permissions p on p.key = tp.permission_key
  where p.requires is not null and not exists (select 1 from public.role_template_permissions x
    where x.template_key = tp.template_key and x.permission_key = p.requires)$$, 'every template is closed under requires');
select is((select array_agg(permission_key order by permission_key) from public.role_template_permissions
  where template_key = 'seller'),
  array['counter.manage','counter.view','orders.manage','orders.view','reviews.moderate','stock.manage','stock.view'],
  'Seller is the 7 keys of today''s seller (S31)');
select is((select array_agg(template_key || ':' || n order by template_key) from (select template_key, count(*) as n
  from public.role_template_permissions group by template_key) c),
  array['accountant:5','cashier:3','manager:22','marketer:6','order_desk:4','seller:7','stockkeeper:4'],
  'template sizes match §5.1');
select is_empty($$select template_key from public.role_template_permissions
  where permission_key in ('employees.manage', 'orders.delivery_fee')$$,
  'employees.manage and orders.delivery_fee are in no template (S13)');
select is((select array_agg(template_key order by template_key) from public.role_template_permissions
  where permission_key = 'sales.attribute'), array['manager'], 'sales.attribute is on the manager template only');
select is((select row(module, kind, requires)::text from public.permissions where key = 'sales.attribute'),
  '(orders,sensitive,)', 'sales.attribute is sensitive, module orders, requires nothing');
select is(array(select p from unnest(array['INSERT','UPDATE','DELETE']) p
  where has_table_privilege('authenticated', 'public.permissions', p)
     or has_table_privilege('store_api', 'public.role_templates', p)
     or has_table_privilege('authenticated', 'public.role_template_permissions', p)
     or has_table_privilege('service_role', 'public.role_template_permissions', p)), '{}'::text[],
  'nobody but a migration writes the catalog (D1)');
select ok(has_table_privilege('authenticated', 'public.permissions', 'SELECT')
  and has_table_privilege('store_api', 'public.role_template_permissions', 'SELECT'), 'the catalog is readable');
select throws_ok($$delete from public.permissions where key = 'stock.view'$$, '23503', null,
  'a key in use cannot be removed (RESTRICT)');
select throws_ok($$insert into public.permissions (key, module, kind, sort_order, label_key)
  values ('Bad Key', 'x', 'view', 1, 'x')$$, '23514', null, 'a malformed key is refused');

select * from finish();
rollback;
