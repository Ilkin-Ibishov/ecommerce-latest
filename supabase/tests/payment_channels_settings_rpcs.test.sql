-- #407 PR 3 (docs/design-notes/bank-commission-407.md §6, §7, §9, §11): owner settings RPCs for payment channels
-- (POS terminals, U1 atomic multi-term installment plans, updates, append-only rate writes & history, store default,
-- set_bank_commission compatibility), staff-safe channel list (BR-13, BR-19), and bank_expected channels_missing_rate
-- & today_bank summary. Fixed UUID prefix 00000000-0000-4000-8000-0000000fd...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000fd0b2', 'pgtap-pc-pr3-b');
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000fda01', 'pc3-owner-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fda02', 'pc3-seller-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fda03', 'pc3-customer-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fda04', 'pc3-owner-b@example.invalid'),
  ('00000000-0000-4000-8000-0000000fda06', 'pc3-accountant-a@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null, full_name = 'Owner A'
  where id = '00000000-0000-4000-8000-0000000fda01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id), full_name = 'Seller A'
  where id = '00000000-0000-4000-8000-0000000fda02';
update public.users set role = 'customer', store_role_id = null
  where id = '00000000-0000-4000-8000-0000000fda03';
update public.users set role = 'admin', store_role_id = null, store_id = '00000000-0000-4000-8000-0000000fd0b2', full_name = 'Owner B'
  where id = '00000000-0000-4000-8000-0000000fda04';
set local session_replication_role = origin;

-- Create a Store A accountant role (holds money.view, not owner) for BR-13/BR-19 tests.
create temp table t_acc_role as
select public.create_store_role('00000000-0000-4000-8000-0000000fda01', 'Accountant PR3', null, 'accountant', null) as id;
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = (select id from t_acc_role), full_name = 'Accountant A'
  where id = '00000000-0000-4000-8000-0000000fda06';
set local session_replication_role = origin;

-- 1-5: Authorization gates (OWNER writes -> RB002, unprivileged list -> RB001).
select throws_ok(
  $$select public.create_payment_channels('{"kind":"pos","label":"X","bank_name":"Y","pct":1}'::jsonb, '00000000-0000-4000-8000-0000000fda02')$$,
  'RB002', null, 'seller cannot create payment channel'
);
select throws_ok(
  $$select public.set_installment_default(6, '00000000-0000-4000-8000-0000000fda02')$$,
  'RB002', null, 'seller cannot set store installment default'
);
select throws_ok(
  $$select public.list_payment_channels('00000000-0000-4000-8000-0000000fda03')$$,
  'RB001', null, 'customer cannot list payment channels'
);

-- 4-6: Owner creates a POS terminal with rate and a second POS terminal without a rate.
create temp table t_ids (k text primary key, id uuid not null);
insert into t_ids (k, id)
select 'pos1', ((public.create_payment_channels(
  '{"kind":"pos","label":"Kapital Kassa","bank_name":"Kapital Bank","refund_returns_commission":true,"pct":1.8,"fixed_fee":0.10}'::jsonb,
  '00000000-0000-4000-8000-0000000fda01'
) -> 'channels' -> 0 ->> 'id')::uuid);

insert into t_ids (k, id)
select 'pos_norate', ((public.create_payment_channels(
  '{"kind":"pos","label":"ABB Kuryer","bank_name":"ABB"}'::jsonb,
  '00000000-0000-4000-8000-0000000fda01'
) -> 'channels' -> 0 ->> 'id')::uuid);

select is(
  (select count(*)::int from jsonb_array_elements(public.bank_expected(public.default_store_id()) -> 'channels_missing_rate') x
   where (x ->> 'id')::uuid = (select id from t_ids where k = 'pos_norate')),
  1,
  'bank_expected lists active no-rate POS terminal in channels_missing_rate before bank start'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.bank_expected(public.default_store_id()) -> 'channels_missing_rate') x
   where (x ->> 'id')::uuid = (select id from t_ids where k = 'pos1')),
  0,
  'bank_expected omits rated POS terminal from channels_missing_rate'
);

-- 6-8: POS rate > 10 rejected, fixed_fee without pct rejected, duplicate active POS label rejected with ST208.
select throws_ok(
  $$select public.create_payment_channels('{"kind":"pos","label":"Bad","bank_name":"B","pct":10.5}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
  'ST177', null, 'create POS rejects pct > 10'
);
select throws_ok(
  $$select public.create_payment_channels('{"kind":"pos","label":"Bad2","bank_name":"B","fixed_fee":0.5}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
  'ST177', null, 'create POS rejects non-zero fixed_fee without pct'
);
select throws_ok(
  $$select public.create_payment_channels('{"kind":"pos","label":"kapital kassa","bank_name":"Kapital Bank"}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
  'ST208', null, 'create POS rejects duplicate active POS label with ST208'
);

-- 8-10: U1 atomic multi-term installment plan creation & rollback on duplicate/invalid row.
select throws_ok(
  format(
    $$select public.create_payment_channels(
      jsonb_build_object(
        'kind', 'installment', 'pos_channel_id', %L, 'label', 'AtomicFail', 'bank_name', 'Kapital Bank',
        'plans', jsonb_build_array(
          jsonb_build_object('term_months', 3, 'pct', 4.5),
          jsonb_build_object('term_months', 3, 'pct', 5.0)
        )
      ),
      '00000000-0000-4000-8000-0000000fda01'
    )$$, (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'U1 rejects duplicate term in same batch'
);
select is(
  (select count(*)::int from public.payment_channels where store_id = public.default_store_id() and label = 'AtomicFail'),
  0,
  'U1 failure rolls back all rows in the batch'
);

create temp table t_birkart as
select public.create_payment_channels(
  jsonb_build_object(
    'kind', 'installment', 'pos_channel_id', (select id from t_ids where k = 'pos1'),
    'label', 'BirKart', 'bank_name', 'Kapital Bank',
    'plans', jsonb_build_array(
      jsonb_build_object('term_months', 3, 'pct', 4.5, 'fixed_fee', 0, 'markup_pct', 0),
      jsonb_build_object('term_months', 6, 'pct', 7.5, 'fixed_fee', 0.25, 'markup_pct', 5),
      jsonb_build_object('term_months', 12, 'pct', null, 'markup_pct', 9)
    )
  ),
  '00000000-0000-4000-8000-0000000fda01'
) as res;

insert into t_ids (k, id)
select 'inst3', ((select res -> 'channels' -> 0 ->> 'id' from t_birkart)::uuid)
union all
select 'inst6', ((select res -> 'channels' -> 1 ->> 'id' from t_birkart)::uuid)
union all
select 'inst12', ((select res -> 'channels' -> 2 ->> 'id' from t_birkart)::uuid);

select is(
  jsonb_array_length((select res -> 'channels' from t_birkart)),
  3,
  'U1 creates all 3 installment terms atomically'
);

-- 11-14: Staff-safe list_payment_channels (BR-13 & BR-19).
select is(
  (public.list_payment_channels('00000000-0000-4000-8000-0000000fda02') ->> 'owner')::boolean,
  false,
  'list_payment_channels returns owner=false for seller'
);
select ok(
  not exists (
    select 1 from jsonb_array_elements(public.list_payment_channels('00000000-0000-4000-8000-0000000fda02') -> 'channels') ch
    where ch ?| array['current_pct', 'current_fixed_fee', 'markup_pct', 'refund_returns_commission', 'rate_set', 'rate_updated_at']
  ),
  'BR-13: seller list contains no commission pct, fixed fee, or markup fields'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.list_payment_channels('00000000-0000-4000-8000-0000000fda02') -> 'channels') ch
   where (ch ->> 'id')::uuid in ((select id from t_ids where k = 'pos_norate'), (select id from t_ids where k = 'inst12'))),
  0,
  'BR-19: seller list hides second no-rate POS terminal and no-rate installment plan'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.list_payment_channels('00000000-0000-4000-8000-0000000fda02') -> 'channels') ch
   where (ch ->> 'id')::uuid in ((select id from t_ids where k = 'pos1'), (select id from t_ids where k = 'inst3'), (select id from t_ids where k = 'inst6'))),
  3,
  'seller list includes active rated POS terminal and active rated installment plans'
);
select is(
  (public.list_payment_channels('00000000-0000-4000-8000-0000000fda06') ->> 'owner')::boolean,
  false,
  'BR-13: accountant holding money.view still gets owner=false on list_payment_channels'
);
select ok(
  not exists (
    select 1 from jsonb_array_elements(public.list_payment_channels('00000000-0000-4000-8000-0000000fda06') -> 'channels') ch
    where ch ?| array['current_pct', 'current_fixed_fee', 'markup_pct', 'refund_returns_commission', 'rate_set', 'rate_updated_at']
  ),
  'BR-13: accountant list_payment_channels omits rate and markup fields'
);
select ok(
  not (public.bank_state('00000000-0000-4000-8000-0000000fda06') ?| array['channels_missing_rate', 'installment_default_months', 'today_bank']),
  'BR-13/BR-19: bank_state strips channels_missing_rate, installment_default_months, and today_bank for non-owner money.view'
);
select ok(
  public.bank_state('00000000-0000-4000-8000-0000000fda01') ?& array['channels_missing_rate', 'installment_default_months', 'today_bank'],
  'bank_state includes channels_missing_rate, installment_default_months, and today_bank for owner'
);

-- 15-16: Adding a 0% rate removes channel from channels_missing_rate (BR-19: 0 != not set).
select lives_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 0, 0, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos_norate')
  ),
  'owner can save a 0% rate row'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.bank_expected(public.default_store_id()) -> 'channels_missing_rate') x
   where (x ->> 'id')::uuid = (select id from t_ids where k = 'pos_norate')),
  0,
  'BR-19: saving 0% rate removes terminal from channels_missing_rate'
);

-- 17-20: Rate history tracks who/when/old->new and append-only order; seller blocked.
select lives_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 2.25, 0.20, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'owner appends a second rate row to POS terminal'
);
select is(
  jsonb_array_length(public.payment_channel_rate_history((select id from t_ids where k = 'pos1'), '00000000-0000-4000-8000-0000000fda01') -> 'items'),
  2,
  'rate history keeps both old and new rate rows'
);
select is(
  (public.payment_channel_rate_history((select id from t_ids where k = 'pos1'), '00000000-0000-4000-8000-0000000fda01') -> 'items' -> 0 ->> 'prev_pct')::numeric,
  1.80::numeric,
  'latest rate history entry reports prev_pct from prior row'
);
select throws_ok(
  format(
    $$select public.payment_channel_rate_history(%L, '00000000-0000-4000-8000-0000000fda02')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'RB002', null, 'seller cannot view rate history'
);
select throws_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 1.5, 0, '00000000-0000-4000-8000-0000000fda02')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'RB002', null, 'seller cannot add payment channel rate'
);
select throws_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 10.01, 0, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST177', null, 'add_payment_channel_rate rejects POS pct > 10'
);
select lives_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 25.00, 0, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst6')
  ),
  'add_payment_channel_rate allows installment pct between 10 and 30'
);
select throws_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 30.01, 0, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst6')
  ),
  'ST177', null, 'add_payment_channel_rate rejects installment pct > 30'
);
select throws_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 2.00, 100.01, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST177', null, 'add_payment_channel_rate rejects fixed_fee > 100'
);

-- 21-24: Updating channel & cascading POS deactivation + preventing reactivating child while parent inactive.
select is(
  (public.update_payment_channel(
    (select id from t_ids where k = 'pos1'),
    '{"active":false}'::jsonb,
    '00000000-0000-4000-8000-0000000fda01'
  ) ->> 'deactivated_plans_count')::int,
  3,
  'deactivating POS terminal reports 3 linked active installment plans deactivated'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"active":true}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst3')
  ),
  'ST208', null, 'cannot activate installment plan while linked POS terminal is inactive'
);
select throws_ok(
  format(
    $$select public.create_payment_channels(
      jsonb_build_object(
        'kind', 'installment', 'pos_channel_id', %L, 'label', 'InactiveParent', 'bank_name', 'Kapital Bank',
        'plans', jsonb_build_array(jsonb_build_object('term_months', 3, 'pct', 4))
      ),
      '00000000-0000-4000-8000-0000000fda01'
    )$$, (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'cannot create active installment plan under inactive POS terminal'
);
select lives_ok(
  format(
    $$select public.update_payment_channel(%L, '{"active":true,"label":"Kapital Main"}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'owner can reactivate and rename POS terminal'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"label":"Hacked"}'::jsonb, '00000000-0000-4000-8000-0000000fda02')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'RB002', null, 'seller cannot update payment channel'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"kind":"installment"}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'update_payment_channel rejects changing kind'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, jsonb_build_object('pos_channel_id', %L), '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst6'), (select id from t_ids where k = 'pos_norate')
  ),
  'ST208', null, 'update_payment_channel rejects changing pos_channel_id'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"term_months":9}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst6')
  ),
  'ST208', null, 'update_payment_channel rejects changing term_months'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"markup_pct":5}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'update_payment_channel rejects non-zero markup_pct on POS terminal'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"refund_returns_commission":true}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'inst6')
  ),
  'ST208', null, 'update_payment_channel rejects refund_returns_commission on installment plan'
);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"label":"ABB Kuryer"}'::jsonb, '00000000-0000-4000-8000-0000000fda01')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'update_payment_channel rejects renaming POS to duplicate active label'
);
select is(
  (public.update_payment_channel(
    (select id from t_ids where k = 'inst6'),
    '{"active":true,"markup_pct":6.5}'::jsonb,
    '00000000-0000-4000-8000-0000000fda01'
  ) ->> 'markup_pct')::numeric,
  6.5::numeric,
  'owner can update installment plan markup and reactivate after POS is active'
);

-- Store default installment months + bounds & preservation.
select throws_ok(
  $$select public.set_installment_default(0, '00000000-0000-4000-8000-0000000fda01')$$,
  'ST208', null, 'set_installment_default rejects 0'
);
select throws_ok(
  $$select public.set_installment_default(37, '00000000-0000-4000-8000-0000000fda01')$$,
  'ST208', null, 'set_installment_default rejects 37'
);
select is(
  (public.set_installment_default(12, '00000000-0000-4000-8000-0000000fda01') ->> 'installment_default_months')::int,
  12,
  'set_installment_default stores 12 months'
);
select is(
  (public.list_payment_channels('00000000-0000-4000-8000-0000000fda01') ->> 'installment_default_months')::int,
  12,
  'owner list_payment_channels returns installment_default_months'
);

-- Legacy set_bank_commission appends a rate row to the first POS terminal, preserving fixed_fee and installment_default_months.
insert into t_ids (k, id)
select 'first_pos', pc.id from public.payment_channels pc
where pc.store_id = public.default_store_id() and pc.kind = 'pos'
order by pc.created_at asc, pc.id asc limit 1;
select public.add_payment_channel_rate((select id from t_ids where k = 'first_pos'), 1.10, 0.25, '00000000-0000-4000-8000-0000000fda01');
select lives_ok(
  $$select public.set_bank_commission(1.75, '00000000-0000-4000-8000-0000000fda01')$$,
  'legacy set_bank_commission still works'
);
select is(
  (select r.pct from public.payment_channel_rate((select id from t_ids where k = 'first_pos')) r),
  1.75::numeric(5,2),
  'set_bank_commission appends rate row to store first POS terminal'
);
select ok(
  (select r.fixed_fee = 0.25 from public.payment_channel_rate((select id from t_ids where k = 'first_pos')) r)
  and (select bs.installment_default_months = 12 from public.bank_settings bs where bs.store_id = public.default_store_id()),
  'set_bank_commission preserves first POS fixed_fee and bank_settings.installment_default_months'
);
select ok(
  (public.set_installment_default(null, '00000000-0000-4000-8000-0000000fda01') -> 'installment_default_months') = 'null'::jsonb
  and (select bs.commission_pct = 1.75 from public.bank_settings bs where bs.store_id = public.default_store_id()),
  'set_installment_default(null) clears default while preserving commission_pct'
);
select public.set_installment_default(12, '00000000-0000-4000-8000-0000000fda01');

-- Cross-store isolation (Store B owner cannot touch Store A channels; §11 decision 1 sole vs two no-rate POS).
select set_config('request.headers', '{"x-store-id":"00000000-0000-4000-8000-0000000fd0b2"}', true);
select throws_ok(
  format(
    $$select public.update_payment_channel(%L, '{"label":"Hijack"}'::jsonb, '00000000-0000-4000-8000-0000000fda04')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST016', null, 'Store B owner cannot update Store A payment channel'
);
select throws_ok(
  format(
    $$select public.add_payment_channel_rate(%L, 1.0, 0, '00000000-0000-4000-8000-0000000fda04')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST016', null, 'Store B owner cannot add rate to Store A payment channel'
);
select throws_ok(
  format(
    $$select public.payment_channel_rate_history(%L, '00000000-0000-4000-8000-0000000fda04')$$,
    (select id from t_ids where k = 'pos1')
  ),
  'ST016', null, 'Store B owner cannot read Store A rate history'
);
select throws_ok(
  format(
    $$select public.create_payment_channels(
      jsonb_build_object(
        'kind', 'installment', 'pos_channel_id', %L, 'label', 'CrossStore', 'bank_name', 'Bank B',
        'plans', jsonb_build_array(jsonb_build_object('term_months', 3, 'pct', 4))
      ),
      '00000000-0000-4000-8000-0000000fda04'
    )$$, (select id from t_ids where k = 'pos1')
  ),
  'ST208', null, 'Store B owner cannot link installment plan to Store A POS terminal'
);
-- Store B has a single no-rate terminal: decision 1 (§11) keeps it visible to Store B sellers; adding a second hides both.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000fda05', 'pc3-seller-b@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_id = '00000000-0000-4000-8000-0000000fd0b2',
  store_role_id = public.ensure_default_store_role('00000000-0000-4000-8000-0000000fd0b2')
  where id = '00000000-0000-4000-8000-0000000fda05';
set local session_replication_role = origin;
select public.create_payment_channels('{"kind":"pos","label":"Only Terminal","bank_name":"Bank B"}'::jsonb, '00000000-0000-4000-8000-0000000fda04');
select is(
  jsonb_array_length(public.list_payment_channels('00000000-0000-4000-8000-0000000fda05') -> 'channels'),
  1,
  '§11 decision 1: store sole active POS terminal without rate stays visible to seller'
);
select public.create_payment_channels('{"kind":"pos","label":"Second Terminal","bank_name":"Bank B"}'::jsonb, '00000000-0000-4000-8000-0000000fda04');
select is(
  jsonb_array_length(public.list_payment_channels('00000000-0000-4000-8000-0000000fda05') -> 'channels'),
  0,
  '§11 decision 1: two active POS terminals without rates are both hidden from seller'
);

-- 31-34: bank_expected.today_bank computes today's expected bank amount from stored estimates & handles missing rate.
-- Back to default store for today_bank test.
select set_config('request.headers', '{}', true);
insert into public.counter_sales (id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values (
  '00000000-0000-4000-8000-0000000fd501', public.default_store_id(), 'h-fd501', now(), now(), 'split', 150.00, 150.00,
  '00000000-0000-4000-8000-0000000fda01', '00000000-0000-4000-8000-0000000fda01', 'posted'
);
insert into public.counter_sale_payments (
  store_id, sale_id, method, amount, channel_id, commission_pct, commission_fixed, commission_est, markup_amount
) values
  (public.default_store_id(), '00000000-0000-4000-8000-0000000fd501', 'card', 100.00,
   (select id from t_ids where k = 'pos1'), 2.25, 0.20, 2.45, 0),
  (public.default_store_id(), '00000000-0000-4000-8000-0000000fd501', 'card_to_card', 50.00,
   null, null, null, null, 0);

select is(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'card_gross')::numeric,
  100.00::numeric,
  'today_bank reports today card gross'
);
select is(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'expected_net')::numeric,
  97.55::numeric,
  'today_bank expected_net subtracts stored commission_est (100 - 2.45 = 97.55)'
);
select is(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'total_expected')::numeric,
  147.55::numeric,
  'today_bank total_expected adds card_to_card (97.55 + 50.00 = 147.55)'
);

-- Yesterday's posted sale and today's voided sale must both be excluded from today_bank.
insert into public.counter_sales (id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status, voided_by, voided_at, void_reason)
values
  ('00000000-0000-4000-8000-0000000fd503', public.default_store_id(), 'h-fd503', now() - interval '1 day', now() - interval '1 day', 'card', 90.00, 90.00,
   '00000000-0000-4000-8000-0000000fda01', '00000000-0000-4000-8000-0000000fda01', 'posted', null, null, null),
  ('00000000-0000-4000-8000-0000000fd504', public.default_store_id(), 'h-fd504', now(), now(), 'card', 70.00, 70.00,
   '00000000-0000-4000-8000-0000000fda01', '00000000-0000-4000-8000-0000000fda01', 'voided',
   '00000000-0000-4000-8000-0000000fda01', now(), 'pgtap voided sale test');
insert into public.counter_sale_payments (
  store_id, sale_id, method, amount, channel_id, commission_pct, commission_fixed, commission_est, markup_amount
) values
  (public.default_store_id(), '00000000-0000-4000-8000-0000000fd503', 'card', 90.00, (select id from t_ids where k = 'pos1'), 2.25, 0.20, 2.23, 0),
  (public.default_store_id(), '00000000-0000-4000-8000-0000000fd504', 'card', 70.00, (select id from t_ids where k = 'pos1'), 2.25, 0.20, 1.78, 0);

select is(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'card_gross')::numeric,
  100.00::numeric,
  'today_bank excludes yesterday and voided sales'
);

-- Posted return refund today (-20.00 card, commission_reversed = 0.45): gross=80.00, est=2.00, net=78.00, has_missing_rate=false.
insert into public.customer_returns (id, source, sale_id, return_number, status, refund_total, request_key, payload_hash, created_by, posted_at)
values ('00000000-0000-4000-8000-0000000fd601', 'counter_sale', '00000000-0000-4000-8000-0000000fd501', 9101, 'posted', 20.00, 'rk-fd601', 'ph-fd601',
  '00000000-0000-4000-8000-0000000fda01', now());
insert into public.customer_return_refunds (id, return_id, method, amount, channel_id, commission_reversed)
values ('00000000-0000-4000-8000-0000000fd602', '00000000-0000-4000-8000-0000000fd601', 'card', 20.00,
  (select id from t_ids where k = 'pos1'), 0.45);

select ok(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'card_gross')::numeric = 80.00
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'estimated_commission')::numeric = 2.00
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'expected_net')::numeric = 78.00
  and not (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'has_missing_rate')::boolean,
  'today_bank applies return_refund negative amount and -commission_reversed without tripping has_missing_rate'
);

-- Legacy payment with channel_id IS NULL uses bank_settings.commission_pct (1.75% of 100.00 = 1.75 -> total est 3.75, net 176.25).
insert into public.counter_sales (id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values ('00000000-0000-4000-8000-0000000fd505', public.default_store_id(), 'h-fd505', now(), now(), 'card', 100.00, 100.00,
  '00000000-0000-4000-8000-0000000fda01', '00000000-0000-4000-8000-0000000fda01', 'posted');
insert into public.counter_sale_payments (store_id, sale_id, method, amount)
values (public.default_store_id(), '00000000-0000-4000-8000-0000000fd505', 'card', 100.00);

select ok(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'card_gross')::numeric = 180.00
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'estimated_commission')::numeric = 3.75
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'expected_net')::numeric = 176.25,
  'today_bank uses bank_settings.commission_pct fallback only for legacy channel_id IS NULL rows'
);

-- Adding an installment payment with NULL commission_est marks today_bank.has_missing_rate = true and expected_net = NULL.
insert into public.counter_sales (id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values (
  '00000000-0000-4000-8000-0000000fd502', public.default_store_id(), 'h-fd502', now(), now(), 'split', 40.00, 40.00,
  '00000000-0000-4000-8000-0000000fda01', '00000000-0000-4000-8000-0000000fda01', 'posted'
);
insert into public.counter_sale_payments (
  store_id, sale_id, method, amount, channel_id, commission_pct, commission_fixed, commission_est, markup_amount
) values (
  public.default_store_id(), '00000000-0000-4000-8000-0000000fd502', 'installment', 40.00,
  (select id from t_ids where k = 'inst12'), null, null, null, 0
);

select ok(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'has_missing_rate')::boolean
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' -> 'expected_net') = 'null'::jsonb,
  'today_bank flags has_missing_rate and nulls expected_net when a channel has no rate'
);
select ok(
  (public.bank_expected(public.default_store_id()) -> 'today_bank' ->> 'known_commission')::numeric = 3.75
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' -> 'estimated_commission') = 'null'::jsonb
  and (public.bank_expected(public.default_store_id()) -> 'today_bank' -> 'total_expected') = 'null'::jsonb,
  'today_bank preserves known_commission (no fallback on no-rate channel) and nulls estimated_commission and total_expected'
);
select ok(
  exists (
    select 1 from jsonb_array_elements(public.bank_expected(public.default_store_id()) -> 'today_bank' -> 'by_channel') c
    where (c ->> 'channel_id')::uuid = (select id from t_ids where k = 'pos1')
      and (c ->> 'gross')::numeric = 80.00
      and (c ->> 'estimated_commission')::numeric = 2.00
      and (c ->> 'expected_net')::numeric = 78.00
      and not (c ->> 'has_missing_rate')::boolean
  )
  and exists (
    select 1 from jsonb_array_elements(public.bank_expected(public.default_store_id()) -> 'today_bank' -> 'by_channel') c
    where (c ->> 'channel_id')::uuid = (select id from t_ids where k = 'inst12')
      and (c ->> 'gross')::numeric = 40.00
      and (c -> 'estimated_commission') = 'null'::jsonb
      and (c -> 'expected_net') = 'null'::jsonb
      and (c ->> 'has_missing_rate')::boolean
  ),
  'today_bank.by_channel reports per-channel gross/commission/net for rated channel and nulls for no-rate channel'
);

-- After start_bank (started = true), bank_state keeps owner fields for owner and strips them for accountant.
select public.start_bank(500.00, '00000000-0000-4000-8000-0000000fda01');
select ok(
  (public.bank_state('00000000-0000-4000-8000-0000000fda01') ->> 'started')::boolean
  and (public.bank_state('00000000-0000-4000-8000-0000000fda01') ?& array['channels_missing_rate', 'installment_default_months', 'today_bank']),
  'bank_state(owner) returns started=true with channels_missing_rate, installment_default_months, and today_bank'
);
select ok(
  (public.bank_state('00000000-0000-4000-8000-0000000fda06') ->> 'started')::boolean
  and not (public.bank_state('00000000-0000-4000-8000-0000000fda06') ?| array['channels_missing_rate', 'installment_default_months', 'today_bank']),
  'bank_state(accountant) returns started=true without owner-only channel/today_bank fields'
);

select * from finish();
rollback;
