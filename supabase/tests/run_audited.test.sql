-- #656 part 2: run_audited runs an allow-listed money or stock function and writes its audit line in the same
-- transaction. Each allowed function must exist once (no overload, so the named call is never ambiguous) and return
-- jsonb or void. A failed action writes no line; only the server roles can call it.
-- Fixed id prefix 00000000-0000-4000-8000-00000065...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000650001', 'run-audited-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000650002', 'run-audited-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000650001';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
where id = '00000000-0000-4000-8000-000000650002';
set local session_replication_role = origin;

-- The list in run_audited, repeated here so a rename or an overload fails a test.
select is(
  (select count(*)::int from unnest(array[
    'approve_cash_close', 'close_cash_box', 'confirm_courier_handover', 'record_bank_check', 'record_bank_movement',
    'record_bank_payout', 'record_cash_count', 'record_cash_movement', 'record_courier_handover', 'record_expense',
    'reopen_courier_handover', 'reverse_bank_movement', 'reverse_bank_payout', 'reverse_cash_movement',
    'reverse_expense', 'set_bank_commission', 'start_bank', 'start_cash_box', 'write_off_courier_debt',
    'post_goods_receipt', 'reverse_goods_receipt', 'post_stocktake',
    'void_counter_sale', 'withdraw_counter_sale', 'post_pending_counter_sale']) as f(name)
   where (select count(*) from pg_catalog.pg_proc p
          where p.pronamespace = 'public'::regnamespace and p.proname = f.name
            and p.prorettype in ('jsonb'::regtype, 'void'::regtype)) = 1),
  25, 'every allowed function exists once and returns jsonb or void');

select throws_ok($$select public.run_audited('delete_store_role', '{}'::jsonb,
  '{"action":"x","entity":"y"}'::jsonb)$$, '42501', null, 'a function outside the list is refused');
select throws_ok($$select public.run_audited('set_bank_commission', '{"p_nope":1}'::jsonb,
  '{"action":"set_bank_commission","entity":"bank"}'::jsonb)$$, '42703', null, 'an unknown parameter is refused');
select throws_ok($$select public.run_audited('set_bank_commission', '{"p_pct":1}'::jsonb, '{"entity":"bank"}'::jsonb)$$,
  '22023', null, 'an audit without an action is refused');

-- Success: the action and its line, together.
select lives_ok($$select public.run_audited('set_bank_commission',
  '{"p_pct": 1.5, "p_session_user": "00000000-0000-4000-8000-000000650001"}'::jsonb,
  '{"actor_id": "00000000-0000-4000-8000-000000650001", "action": "set_bank_commission", "entity": "bank",
    "details": {"commission_pct": 1.5}}'::jsonb)$$, 'the owner sets the commission through run_audited');
select is((select commission_pct from public.bank_settings where store_id = '00000000-0000-4000-8000-000000000001'),
  1.50::numeric, 'the action ran');
select is((select count(*)::int from public.audit_log where action = 'set_bank_commission'
           and actor_id = '00000000-0000-4000-8000-000000650001'), 1, 'one line was written');
select is((select changes->>'commission_pct' from public.audit_log where action = 'set_bank_commission'
           and actor_id = '00000000-0000-4000-8000-000000650001'), '1.5', 'the line keeps the details');
select is((select store_id from public.audit_log where action = 'set_bank_commission'
           and actor_id = '00000000-0000-4000-8000-000000650001'),
  '00000000-0000-4000-8000-000000000001'::uuid, 'the line is in the request store');

-- Failure: the function's own error comes back unchanged and no line is written.
select throws_ok($$select public.run_audited('set_bank_commission',
  '{"p_pct": 2, "p_session_user": "00000000-0000-4000-8000-000000650002"}'::jsonb,
  '{"actor_id": "00000000-0000-4000-8000-000000650002", "action": "set_bank_commission", "entity": "bank"}'::jsonb)$$,
  'RB002', null, 'a seller is refused with the function''s own error');
select is((select count(*)::int from public.audit_log where actor_id = '00000000-0000-4000-8000-000000650002'), 0,
  'a refused action writes no line');

-- A void function: the error passes through and nothing is logged.
select throws_ok($$select public.run_audited('post_goods_receipt',
  '{"p_receipt_id": "00000000-0000-4000-8000-0000006500ff", "p_actor_id": "00000000-0000-4000-8000-000000650001"}'::jsonb,
  '{"actor_id": "00000000-0000-4000-8000-000000650001", "action": "post_goods_receipt", "entity": "goods_receipt"}'::jsonb)$$,
  null, null, 'posting a missing receipt fails');
select is((select count(*)::int from public.audit_log where action = 'post_goods_receipt'
           and actor_id = '00000000-0000-4000-8000-000000650001'), 0, 'and writes no line');

select ok(not has_function_privilege('authenticated', 'public.run_audited(text, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.run_audited(text, jsonb, jsonb)', 'execute'),
  'browsers cannot call run_audited');

select * from finish();
rollback;
