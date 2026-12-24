-- #673: the shop window search (search_products) finds products whatever letters the customer types, and only in the
-- request's store. Ids use the prefix 00000000-0000-4000-8000-0000006730..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into public.stores (id, slug) values
  ('00000000-0000-4000-8000-0000006730a1', 'pgtap-search-a'),
  ('00000000-0000-4000-8000-0000006730b1', 'pgtap-search-b');
insert into public.products (id, slug, brand, price, store_id) values
  ('00000000-0000-4000-8000-000000673001', 'pgtap-s-box', 'Zqgold Gifts', 60, '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673002', 'pgtap-s-candle', null, 42, '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673003', 'pgtap-s-rose', null, 190, '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673004', 'pgtap-s-other', null, 10, '00000000-0000-4000-8000-0000006730b1');
insert into public.product_translations (product_id, lang_code, title, description, store_id) values
  ('00000000-0000-4000-8000-000000673001', 'az', 'Zqx Qızılı Hədiyyə Qutusu', 'Şokolad və ətirli şam', '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673001', 'en', 'Zqx Golden Gift Box', null, '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673002', 'az', 'Zqx Aromatik Şam Dəsti', null, '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673003', 'az', 'Zqx Qırmızı Qızılgül Buketi', 'Çiçək', '00000000-0000-4000-8000-0000006730a1'),
  ('00000000-0000-4000-8000-000000673004', 'az', 'Zqx Hədiyyə Qutusu', null, '00000000-0000-4000-8000-0000006730b1');

-- Slugs found for a query in store A (a request of the API: service_role with the store header), in the answer's order.
create function pg_temp.found(q text, lang text default 'az') returns text language plpgsql as $$
declare v text;
begin
  set local role service_role;
  set local request.jwt.claims = '{"role":"service_role"}';
  set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000006730a1"}';
  select coalesce(string_agg(s.slug, ' ' order by s.n), '') into v
  from public.search_products(q, lang) with ordinality s(id, slug, price, title, description, rank, n);
  reset role;
  reset request.jwt.claims;
  reset request.headers;
  return v;
end $$;

select is(pg_temp.found('hediyye qutusu'), 'pgtap-s-box', 'no Azerbaijani letters typed: "hediyye qutusu" finds "Hədiyyə Qutusu"');
select is(pg_temp.found('QUTUSU HƏDİYYƏ'), 'pgtap-s-box', 'capitals, İ and the order of the words do not matter');
select is(pg_temp.found('qizilgul'), 'pgtap-s-rose', 'ı typed as i');
select is(pg_temp.found('cicek'), 'pgtap-s-rose', 'ç typed as c, found in the description');
select is(pg_temp.found('sam'), 'pgtap-s-candle pgtap-s-box', 'ş typed as s; the title match comes before the description match');
select is(pg_temp.found('şam'), 'pgtap-s-candle pgtap-s-box', 'ş typed as ş finds the same');
select is(pg_temp.found('gift box'), 'pgtap-s-box', 'another language''s title and the brand are searched too');
select is(pg_temp.found('zqx hediyye'), 'pgtap-s-box', 'another store''s product is not found');
select is(pg_temp.found('%'), '', 'LIKE''s own signs match literally');
select is(pg_temp.found('   '), '', 'an empty query finds nothing');

select * from finish();
rollback;
