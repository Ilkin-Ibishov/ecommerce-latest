# Reproducible database S3a, round 1: close the audit's checker and test gaps

Four small, exact changes on `phase/reproducible-database` (PR #51). Nothing else. Read
`AGENTS.md`, `supabase/AGENTS.md` and part 6 of `docs/audits/reproducible-database-notes.md`. The
design note is approved. If something below turns out to be wrong, stop on that item and say so in
the notes; do not guess another fix.

## Rules for this run

- **Use no MCP tools at all**, Supabase, GitHub and Railway included. Contact no hosted database: no
  `supabase login` or `link`, no `--remote`, no `db push`, `db pull` or `migration repair`.
- The **local** stack is running and built from the six migrations. Use only
  `pnpm exec supabase test db` and
  `docker exec -i supabase_db_ecommerce-latest psql -U postgres -d postgres`, with every write inside
  `begin; … rollback;`. Do not start, stop or reset the stack, and do not touch other containers.
- Read no `.env` file or credential, and nothing outside this checkout, except the temporary files
  you create yourself. Do not push, switch branches, stash, or touch tags or `docs/inbox/`.
- Change no file under `supabase/migrations/`, `supabase/archive/` or `docs/tasks/`, and no
  application code. Do not delete, rename, skip or weaken a test. Work directly; start no sub-agents.

## 1. `scripts/audit/check-invariants.mjs`: exempt the known `is_admin()`, not its name

In `security-definer-service-role-privileges`, `if (name === 'is_admin') continue;` skips every
function with that name, so `SELECT true` and `is_admin(uuid)` pass. Skip only when **both** hold:
- `e.fn[0]` matches `/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_admin\s*\(\s*\)\s*RETURNS\s+boolean\b/i`;
- the body, lower-cased, trimmed and with each run of whitespace replaced by one space, equals
  `select exists ( select 1 from public.users where id = auth.uid() and role = 'admin' )`.

Anything else goes through the normal checks. Keep the comment, updated.

Add these tests to `artifacts/store/src/__tests__/invariant-definer-grants.test.ts`, using its
`run()` helper. The first two must fail on the current checker:
- `public.is_admin()` with the body `SELECT true` is reported;
- `public.is_admin(p uuid) RETURNS void`, `SECURITY DEFINER`, granted to `anon`, is reported;
- the baseline's real `is_admin()`, read from its migration file, gives 0 hits.

## 2. Same check: start afresh at the baseline

A new database never runs the archive, but the checker replays it first, so a role the archive
revoked still counts as revoked when the baseline creates the function. When the loop over `migs`
reaches `supabase/migrations/20261130061537_remote_schema.sql`, clear both `definers` and `roles`
before reading its events. Explain why in one comment. Do not handle `DROP FUNCTION`: state is kept by
name only, so dropping one overload would hide another. Item 3 covers it.

Add one test. In a temporary root, an archived migration
`supabase/archive/pre-baseline/migrations/20261110000000_old.sql` creates and closes `drain_stock`.
The baseline file name then creates it again without a REVOKE. The test expects exit 1 and
`"drain_stock" ends with EXECUTE for public, anon, authenticated`. It must fail on the current checker.

## 3. New `supabase/tests/schema_security.test.sql`: check the built database

SQL patterns miss many spellings (audit finding 5), so check what Postgres built. Use pgTAP, in
`begin; … rollback;` like the other files. Write assertions 1-4 with `is_empty`, so a failure prints the
offending rows. Assertions 1-4 were checked on the fresh local database and hold today:
1. Client roles (`anon` or `authenticated`, by `has_function_privilege`) can execute no `SECURITY DEFINER`
   function in `public`, except `is_admin()`, which RLS policies call as the caller, and the trigger
   functions `handle_new_user()` and `trg_capture_stocktake_line_snapshot()`, which PostgREST cannot
   call. Match the full signature through `p.oid::regprocedure::text`, stripping a leading `public.`, not
   `proname`. Do not exempt trigger functions in general. Put each reason in a comment.
2. Every ordinary or partitioned table in `public` has RLS enabled.
3. Every view or materialized view in `public` on which a client role holds `SELECT` (check with
   `has_any_column_privilege`, so column grants count) has `security_invoker=true` or
   `security_invoker=on` in `reloptions`. The one exception is `product_variant_public_availability`, which
   shoppers read by design. Before you write that comment, find the reason in the archived M2c migration.
4. No policy on `public.stock_movements` applies to anything but `SELECT`.
5. `public.is_admin()` returns false for a signed-in customer and for `anon` with no claims, and true
   for an admin. Use the same fixture pattern as `goods_receipt_insert_policy.test.sql`.

## 4. Close the nine pgTAP gaps

In the existing files. Update each `plan(n)`. Change no existing assertion.
- `on_hand_repair.test.sql`: with `set local role`, a direct `on_hand` update is refused with
  `55000` for `service_role`, and for `authenticated` signed in as staff. Reset the role after each.
  Put these before the `rebuild_on_hand` call, which leaves its setting on. Also assert that neither
  `anon` nor `authenticated` can execute `rebuild_on_hand(uuid)`.
- `variant_cost_basis.test.sql`: neither client role can execute
  `recompute_variant_cost(uuid, timestamptz)`. Also add a fourth variant whose ledger is
  `goods_receipt` +5 then `goods_receipt` -5, on different dates. The replay does not raise, and the
  -5 row has basis 0 and average 0.
- `on_hand_insert_guard.test.sql`: inserting a variant with stock is also refused with `55000` for an
  admin, with `inventory.allow_on_hand_repair` set to `true` (turn it off again afterwards), and from
  inside another trigger (a temporary table whose trigger inserts the variant).
- `goods_receipt_insert_policy.test.sql`: as staff, updating their own clean draft to set `posted_by`,
  `posted_at` or `transaction_id` (one assertion each) is refused with `42501`. Add a control: an
  allowed update of that draft changes exactly one row, so the refusals cannot pass only because RLS
  hides the row. Use a column you have read in the table definition.

**Prove that each new assertion in items 3 and 4 can fail.** For each, break the rule it guards with SQL
inserted straight after that file's `begin;`, run the whole file through `psql` so its `rollback;`
undoes the change, and record the mutation with the `not ok` line. Run each file unmutated too. An
assertion that no mutation breaks is a finding: report it. Keep the mutated copies in the operating
system's temporary directory; do not commit them.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants:strict` and
  `pnpm exec supabase test db` pass. `pnpm run docs:index` has been run.
- Four commits, one per item, and a fifth for the notes. Each ends with exactly one trailer naming the
  model that did the work; do not use a Claude co-author line.
- Append "S3a round 1, part 7" to `docs/audits/reproducible-database-notes.md`, just before
  "## Still to do in S3a". Include real command output, each mutation with its failing line, every test
  you changed by name, every deviation, and **Blocked / Assumptions / Not verified**. Leave parts 1-6 alone.
- Integration and E2E tests do not run here. Do not say they passed, or that CI proves any of this.
