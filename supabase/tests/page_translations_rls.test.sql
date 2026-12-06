-- CNT-008: Draft page translations must not be readable by anon or customers.
-- Admins retain full read/write access to both draft and published page translations.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin-pages@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'cust-pages@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

insert into public.pages (id, slug, published) values
  ('00000000-0000-4000-8000-0000000000c1', 'pgtap-published-page', true),
  ('00000000-0000-4000-8000-0000000000c2', 'pgtap-draft-page', false);

insert into public.page_translations (id, page_id, locale, title, content) values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1', 'en', 'Published Title', '<p>Public</p>'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000c2', 'en', 'Secret Draft Title', '<p>Unannounced promo</p>');

-- 1. Anon can read published translation, cannot read draft translation.
set local role anon;
reset request.jwt.claims;
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';

select is(
  (select count(*) from public.page_translations where id = '00000000-0000-4000-8000-0000000000d1'),
  1::bigint,
  'anon can read published page translation'
);

select is(
  (select count(*) from public.page_translations where id = '00000000-0000-4000-8000-0000000000d2'),
  0::bigint,
  'anon cannot read draft page translation'
);

select throws_ok(
  $$insert into public.page_translations (page_id, locale, title, content)
    values ('00000000-0000-4000-8000-0000000000c1', 'az', 'Hacked', '<p>No</p>')$$,
  '42501', null,
  'anon cannot insert page translations'
);

-- 2. Authenticated customer can read published translation, cannot read draft translation.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

select is(
  (select count(*) from public.page_translations where id = '00000000-0000-4000-8000-0000000000d1'),
  1::bigint,
  'customer can read published page translation'
);

select is(
  (select count(*) from public.page_translations where id = '00000000-0000-4000-8000-0000000000d2'),
  0::bigint,
  'customer cannot read draft page translation'
);

select throws_ok(
  $$insert into public.page_translations (page_id, locale, title, content)
    values ('00000000-0000-4000-8000-0000000000c2', 'az', 'Cust Draft', '<p>No</p>')$$,
  '42501', null,
  'customer cannot insert page translations'
);

-- 3. Admin can read both published and draft translations and insert/update translations.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

select is(
  (select count(*) from public.page_translations
   where id in ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2')),
  2::bigint,
  'admin can read both published and draft page translations'
);

select lives_ok(
  $$insert into public.page_translations (page_id, locale, title, content)
    values ('00000000-0000-4000-8000-0000000000c2', 'az', 'Admin Draft AZ', '<p>Draft</p>')$$,
  'admin can insert draft page translation'
);

select lives_ok(
  $$update public.page_translations set title = 'Updated Draft'
    where id = '00000000-0000-4000-8000-0000000000d2'$$,
  'admin can update draft page translation'
);

select * from finish();
rollback;
