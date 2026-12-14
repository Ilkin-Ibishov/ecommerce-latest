-- S12b (design note categories-and-delivery-methods.md §2 rule 2): a product belongs to one category.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into public.categories (id, slug, parent_id) values
  ('00000000-0000-4000-8000-0000000013c1', 's12b-main', null),
  ('00000000-0000-4000-8000-0000000013c3', 's12b-other', null);
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000013d1', 's12b-p1', 10);
insert into public.product_categories (product_id, category_id)
values ('00000000-0000-4000-8000-0000000013d1', '00000000-0000-4000-8000-0000000013c1');

select throws_ok($$insert into public.product_categories (product_id, category_id)
  values ('00000000-0000-4000-8000-0000000013d1', '00000000-0000-4000-8000-0000000013c3')$$,
  '23505', null, 'a product cannot get a second category');
select lives_ok($$update public.product_categories set category_id = '00000000-0000-4000-8000-0000000013c3'
  where product_id = '00000000-0000-4000-8000-0000000013d1'$$, 'moving a product to another category works');
select is((select count(*)::int from public.product_categories where product_id = '00000000-0000-4000-8000-0000000013d1'),
  1, 'the product still has exactly one category');

select * from finish();
rollback;
