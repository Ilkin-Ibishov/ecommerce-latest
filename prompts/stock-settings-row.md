# Stock functions must still refuse reserved stock when `site_settings` has no row

One small change on `fix/stock-settings-row`, stacked on `phase/reproducible-database` (PR #51). Read
`AGENTS.md` (Deny) and `supabase/AGENTS.md`. You add one migration and one pgTAP file. Do not write a
notes file and do not describe test output in any file: the reviewer runs the proofs.

## The bug

Two functions read the setting like this (baseline `supabase/migrations/20261130061537_remote_schema.sql`):

    SELECT COALESCE(allow_negative_stock, false) INTO v_allow_negative
    FROM public.site_settings
    LIMIT 1;

With zero rows, `SELECT INTO` sets the variable to NULL (the `COALESCE` never runs). `NOT v_allow_negative`
is then NULL and the `ST014` reserved-stock check is skipped. Migration `20261201100000` restores the
row, but nothing stops a delete. Both are the **latest** definitions (no later migration redefines
them, and no other function reads `site_settings`):

1. `public.decrement_order_stock(uuid, jsonb, uuid)`: lines 1009-1091 (read at 1035-1037, used at 1062).
   `SECURITY DEFINER`, no `search_path`. Grants: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (1093),
   `postgres` and `service_role` keep EXECUTE.
2. `public.trg_apply_stock_movement()`: lines 2970-3034 (read at 2989-2991, used at 2992 and 3006).
   Trigger function, `SECURITY INVOKER`. Its `IF v_allow_negative` at 3006 is NULL-safe (NULL goes to the
   strict `ELSE` branch), so only the 2992 check is broken.

## 1. Migration `supabase/migrations/20261202090000_stock_settings_row_missing.sql` (new)

Re-create exactly those two functions with `CREATE OR REPLACE`, copying each body **verbatim** from the
lines above, with one change in each: replace the three lines of the read with

    v_allow_negative := COALESCE((SELECT ss.allow_negative_stock FROM public.site_settings ss LIMIT 1), false);

Keep the signature, `LANGUAGE`, `SECURITY` clause, defaults and the declared `v_allow_negative boolean := false`.
Do not add a `search_path`. Do not change anything else. `CREATE OR REPLACE` keeps owner and grants; still
repeat `REVOKE ALL ON FUNCTION public.decrement_order_stock(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;`
at the end so the migration states it. Start with a short comment: what and why, and the source lines.
Do not edit the baseline or any other migration.

## 2. Test `supabase/tests/stock_settings_row.test.sql` (new)

Follow `supabase/tests/negative_stock.test.sql` (header, `begin;`, pgtap extension, `plan(n)`,
`select * from finish();`, `rollback;`) and copy the user, product, variant, `set_variant_stock_safe` and
`reservations` insert fixtures from `supabase/tests/reservations.test.sql` (lines 7-44). Use new UUIDs.
Stock goes in through `set_variant_stock_safe`; plain `insert into public.stock_movements` is fine here
(the file name has no "reserv", so `reservations-are-not-movements` does not apply). Never hide text from a
check. Fixture: variants with `on_hand` 5 and an active reservation of 4 (available 1).

Assertions, each with a clear name:
- Row present, `allow_negative_stock = false` (the default): `decrement_order_stock` for 3 raises `ST014`;
  an `online_sale` movement of `-3` raises `ST014`. For 1, both succeed (`lives_ok`).
- Row present, `update public.site_settings set allow_negative_stock = true`: the order for 3 and the
  `online_sale` movement of `-3` both succeed (`lives_ok`), unchanged behaviour.
- Row **deleted** (`delete from public.site_settings;` inside the transaction): the order for 3 raises
  `ST014`, the `online_sale` movement of `-3` raises `ST014`, and a request for 1 still succeeds.
  First assert that `select count(*) from public.site_settings` is 0, so the test proves the setup.
Call `decrement_order_stock` as `service_role` (`set local role service_role` ... `reset role`), as
`reservations.test.sql` C8 does. A `lives_ok` that changes stock must not disturb the next case: use a
separate variant per case. Keep the file under 200 lines.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no `--remote`,
  no `db push`, `db pull` or `migration repair`.
- Use only local tools. Run the new test with `pnpm exec supabase test db` on the local stack if it is
  running; do not start, stop or reset the stack and do not touch other containers. If it is not running,
  stop and say so.
- Do not regenerate or edit `supabase/schema.snapshot.txt`: the reviewer does, with `pnpm db:rebuild`
  (without `--check`), after reviewing your diff.
- Change only the two new files. Do not push, switch branches, stash, amend, rebase, reset or revert.
  Commit as `fix(db): ...`. Do not delete or skip any test. No `as any`, no `@ts-ignore`.
