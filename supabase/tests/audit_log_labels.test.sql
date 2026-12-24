-- #652: an audit line keeps a readable name for its target and for the people it names, saved when it is written.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000a1b01', 'pgtap-audit-labels');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000a1b02', 'audit-labels-owner@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000a1b01"}'),
  ('00000000-0000-4000-8000-0000000a1b03', 'audit-labels-courier@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000a1b01"}');
update public.users set full_name = 'Aysel Kuryer' where id = '00000000-0000-4000-8000-0000000a1b03';

insert into public.products (id, store_id, slug, price)
values ('00000000-0000-4000-8000-0000000a1b04', '00000000-0000-4000-8000-0000000a1b01', 'qirmizi-qutu', 45);
insert into public.product_translations (store_id, product_id, lang_code, title) values
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b04', 'en', 'Red box'),
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b04', 'az', 'Qırmızı qutu');
insert into public.suppliers (id, store_id, name)
values ('00000000-0000-4000-8000-0000000a1b05', '00000000-0000-4000-8000-0000000a1b01', 'Bakı Topdan');

insert into public.audit_log (store_id, actor_id, action, entity, entity_id, changes) values
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b02', 'update_product', 'product',
   '00000000-0000-4000-8000-0000000a1b04', '{}'),
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b02', 'update_supplier', 'supplier',
   '00000000-0000-4000-8000-0000000a1b05', '{}'),
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b02', 'delete_product', 'product',
   '00000000-0000-4000-8000-0000000a1b06', '{"label":"Silinmiş məhsul"}'),
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b02', 'assign_order_courier', 'order',
   '00000000-0000-4000-8000-0000000a1b07', '{"courier_id":"00000000-0000-4000-8000-0000000a1b03","old_courier_id":"not-a-uuid"}'),
  ('00000000-0000-4000-8000-0000000a1b01', '00000000-0000-4000-8000-0000000a1b02', 'update_settings', 'site_settings',
   null, '{"x":1}');

select is((select changes ->> 'label' from public.audit_log where action = 'update_product'
           and entity_id = '00000000-0000-4000-8000-0000000a1b04'), 'Qırmızı qutu', 'product line keeps the az title');
select is((select changes ->> 'label' from public.audit_log where action = 'update_supplier'
           and entity_id = '00000000-0000-4000-8000-0000000a1b05'), 'Bakı Topdan', 'supplier line keeps the name');
select is((select changes ->> 'label' from public.audit_log where action = 'delete_product'
           and entity_id = '00000000-0000-4000-8000-0000000a1b06'), 'Silinmiş məhsul', 'a label the writer gave is kept');
select is((select changes ->> 'courier_name' from public.audit_log where action = 'assign_order_courier'
           and entity_id = '00000000-0000-4000-8000-0000000a1b07'), 'Aysel Kuryer', 'a courier id gets the courier name');
select ok((select not (changes ? 'old_courier_name') from public.audit_log where action = 'assign_order_courier'
           and entity_id = '00000000-0000-4000-8000-0000000a1b07'), 'a value that is not an id is left alone');
select is((select changes from public.audit_log where action = 'update_settings'
           and store_id = '00000000-0000-4000-8000-0000000a1b01'), '{"x":1}'::jsonb, 'a line with no target is unchanged');

-- The name survives the rename: the line keeps the name it had when it was written.
update public.suppliers set name = 'Yeni ad' where id = '00000000-0000-4000-8000-0000000a1b05';
select is((select changes ->> 'label' from public.audit_log where action = 'update_supplier'
           and entity_id = '00000000-0000-4000-8000-0000000a1b05'), 'Bakı Topdan', 'the saved name outlives a rename');

select is(has_function_privilege('authenticated', 'public.audit_entity_label(text, uuid)', 'EXECUTE'), false,
          'the label reader is server only');

select * from finish();
rollback;
