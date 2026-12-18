# Supabase projects

The account holds several Supabase projects and **most have nothing to do with this repo**. Check a project's actual
tables and migration history before touching it. The current test and production projects, refs and settings are in
`test-deployment.md`; this page keeps what is true of the older project and of the harness's limits.

## `ecommerce-warehouse` (ref `jcvsnoiacrknzejouxah`, ap-south-1, Postgres 17)

The original test/CI project, now paused (replaced by `satio-test`). Its facts still explain old behaviour:

- Its schema comes from this repository's migrations (S3a): `supabase/migrations/` starts with a baseline pulled from
  it. The old `schema.sql` and the 79 earlier migrations are read-only history in `supabase/archive/pre-baseline/`;
  neither was complete, which caused many CI failures in November 2026.
- **To see what the schema contains, read `supabase/schema.snapshot.txt`** (`pnpm db:rebuild` generates it from an
  empty local database; objects and grants, no rows). If a call fails with "column/function X does not exist", look
  there first, then check whether X's migration is applied to the project you target. A hosted change needs the
  owner's login and approval.
- The CLI and advisors label every project's environment `production`. That label alone is not a reason to refuse
  test use, but it is what `AGENTS.md`'s "never migrate against production" rule is about: check the ref.
- Seed data (`scripts/seed-test-data.ts`, every CI run): `test-product-1/2/3` with `az`+`en` translations. **Only
  `test-product-1` has a variant**; tests that need stock must name it, never "any `test-product-%`". Without a
  variant the add-to-cart button never renders.
- Integration runs leave permanent orphan products by design (see "Test data on the test project" in
  `agent-ops-gotchas.md`).
- The storefront product listing orders by `sort_order` (0 for every row), so `ProductsPage.tsx` also orders by `id`.
  A listing query without a tiebreaker has an undefined pagination order; watch for it elsewhere.

## Service-role key

`supabase projects api-keys --project-ref <ref>` is blocked by the harness's safety guardrail (Bash, Edit, even
redirected to a file). The anon key comes through the Supabase MCP `get_publishable_keys`; only the service-role key
is blocked. If a task needs it, ask the user to supply it in chat.

## What the harness blocks (verified 2026-11-10)

The auto-mode classifier blocks some Supabase MCP calls by kind of statement. One blocked attempt does not mean the
whole tool is unusable:

- `apply_migration`: always declined, however small.
- `execute_sql` with `CREATE TRIGGER`, a bulk or multi-table `DELETE`, or an `UPDATE` of a privilege/role column:
  declined, even split into smaller statements or on a test-only row. (One role update went through on 2026-12-04
  at the owner's explicit request; do not count on it.)
- Goes through: `CREATE OR REPLACE FUNCTION`, `ALTER TABLE ... ADD COLUMN`, `GRANT`/`REVOKE`, plain `INSERT`, `UPDATE`
  of non-privilege columns.

**Do not work around a block by splitting the SQL or using another tool.** That is how this project's schema drifted
from the repository. A schema change reaches a database only as a committed migration
(`docs/archive/tasks/reproducible-database.md` §3), with the owner's approval. If a block stops other work, ask the owner.

## Test OTP bypass

Phone `+994550000001` / code `999999` is kept in the test environment on purpose (owner, 2026-11-18) for E2E and
manual sign-in. `lib/otp.ts` turns it off when `NODE_ENV=production` and the API refuses to boot with
`DEV_LOGIN_PHONES` set there; never set it in production (`production-setup.md` §2).
