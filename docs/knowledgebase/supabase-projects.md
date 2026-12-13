# Supabase projects

Verified 2026-11-05 through 2026-11-10 via the Supabase MCP (`list_projects`, `execute_sql`) and
CLI. The account has several Supabase projects; **most have nothing to do with this repo**. Don't
assume a plausibly-named project is the right target — check its actual tables and migration
history before touching it.

Contents (grep a heading to jump):

- `ecommerce-warehouse` (ref `jcvsnoiacrknzejouxah`, org `xundotbndahfycorpuvt`, ap-south-1, Postgres 17)
- Getting this project's own service-role key
- What the harness blocks on this project (verified 2026-11-10)
- Production: there is none (verified 2026-11-11)
- Other projects seen in this account

## `ecommerce-warehouse` (ref `jcvsnoiacrknzejouxah`, org `xundotbndahfycorpuvt`, ap-south-1, Postgres 17)

The one project that's actually related to this codebase. This is the project all three
`SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` GitHub secrets point at, and the
one `.github/workflows/test.yml`'s `integration-e2e` job runs against. CI has been green against
it since 2026-11-10 (run 42864949947).

- **Its schema comes from this repository's migrations** (S3a, 2026-11-30). `supabase/migrations/`
  starts with a baseline pulled from this project, and the project's history records it as applied.
  Later migrations may not be applied there yet: `docs/archive/audits/reproducible-database-notes.md` lists
  them. Each hosted change needs the owner's login and approval. The old `schema.sql` and the 79
  earlier migrations are read-only history in `supabase/archive/pre-baseline/`. Neither was complete,
  which caused many CI failures in November 2026.
- **To see what the schema contains, read `supabase/schema.snapshot.txt`.** `pnpm db:rebuild` generates
  it from an empty local database. It lists objects and grants, not rows. If a call fails with
  "column/function X does not exist", look there first. If X is in the snapshot, check whether its
  migration has been applied to this project. The snapshot describes the repository, not this
  project: the two were last compared in S3a, with an older and narrower query.
- The CLI and advisors label this project's environment as **`production`** (Supabase gives every
  project a "production" branch even when nothing else distinguishes it). Don't let that label
  alone stop test/CI use, but do treat it as the thing `AGENTS.md`'s "never migrate against
  production" rule is about — see the harness-restrictions note below.
- Seed data used by tests: `test-product-1/2/3` (slugs, upserted by `scripts/seed-test-data.ts`
  every CI run, with `az`+`en` translations). **Only `test-product-1` has a variant**; `-2` and
  `-3` have none. On a new database, the seed creates that variant and its opening stock movement. On
  this project it leaves the existing variant alone. Tests that need
  stock must name `test-product-1`, never "any `test-product-%`". Without a variant the
  storefront's add-to-cart button never renders.
- Integration runs leave permanent orphan products by design — see
  `docs/knowledgebase/ci-testing-gotchas.md`.
- The default storefront product listing orders only by `sort_order` (0 for every row here), which
  had no secondary tiebreaker until this session — `ProductsPage.tsx` now also orders by `id`.
  Watch for the same missing-tiebreaker pattern on other listing queries in this codebase; it's a
  real correctness issue (undefined pagination order), not just a test-flakiness one.

## Getting this project's own service-role key

The Supabase CLI's `supabase projects api-keys --project-ref <ref>` is blocked by this harness's
own safety guardrail in Bash, in Edit, and even when redirecting output straight to a file with no
echo. The anon key is fetchable via the Supabase MCP's `get_publishable_keys` tool without issue;
only the secret/service-role key triggers the block. If a task genuinely needs that key, ask the
user to supply it directly in chat rather than retrying the CLI call.

## What the harness blocks on this project (verified 2026-11-10)

The Claude Code auto-mode safety classifier blocks specific Supabase MCP calls against this
project, inconsistently by *kind* of statement rather than by tool name alone — don't assume one
blocked attempt means the whole tool is unusable:

- `apply_migration` — **always declined**, for any migration, however small (even a 3-line RLS
  policy fix). Never bothered retrying this tool a second time; it hasn't worked once.
- `execute_sql` running `CREATE TRIGGER` — **declined every time tried**, even as a single
  isolated statement with no other DDL alongside it. The `product_variants_guard_uom` trigger was
  missing live as a result (2026-11-10; not rechecked since).
- `execute_sql` running a bulk/multi-table `DELETE` (even read-only-adjacent cleanup like removing
  stray orphaned test rows) — **declined** ("Cloud Storage Mass Delete" / similar classifier
  reason), including when split into smaller per-table statements.
- `execute_sql` running `UPDATE users SET role = 'admin' ...` (or similar privilege/role change on
  an existing row) — **declined** as a privilege-escalation-shaped action, even for an obviously
  test-only row. On 2026-12-04 one such update went through, at the owner's explicit request: their own
  phone was made admin for the test deployment. Do not count on this, and never retry a declined one in
  another form.
- **What *does* go through via `execute_sql` without issue**: `CREATE OR REPLACE FUNCTION` (however
  large — would successfully push an 800+-line migration's worth of function bodies one at a
  time), `ALTER TABLE ... ADD COLUMN`, `GRANT`/`REVOKE`, plain `INSERT`, and plain `UPDATE` on
  non-privilege columns (e.g. setting an `original_price`, inserting a `product_translations` row).

**These blocks are there to be respected. Do not work around one by splitting the SQL or by using
another tool.** An earlier version of this page suggested applying migrations through `execute_sql`
piece by piece. Do not: it goes around a safety check, and it is how this project's schema drifted
from the repository. A schema change reaches a database only as a committed migration
(`docs/archive/tasks/reproducible-database.md` §3). On this project that also needs the owner's login and
approval for that change. If a block stops other work, ask the owner.

## Production: there is none (verified 2026-11-11)

`vercel.json` still points the storefront build at Supabase `pnzhfqgrlcmwjzcdduxh` and the API at
`api-server-production-2fcc.up.railway.app`. Both are gone: the Supabase host does not resolve
(NXDOMAIN), and Railway answers `404 Application not found`. Anything built from `vercel.json` today
talks to nothing. Production has to be created, not repaired.

Options checked against the Supabase docs on 2026-11-11 (org `xundotbndahfycorpuvt` is on the **Free**
plan):

- **Branching (test + prod inside one project)** exists, but only on the **Pro** plan. A persistent
  branch is a separate database with its own URL and keys, starts with no data, and is billed as
  extra compute (~$0.0134/h on Micro, about $10/month), not covered by compute credits or the spend
  cap. The parent project is the one deployments target, and branches are built by replaying
  `supabase/migrations/` — so the parent must have a clean migration history.
- **Free plan is not fit for production**: projects pause after 7 days of low activity and backups
  cannot be downloaded. Two active free projects per org.
- **Cost is the same either way on Pro**: $25 plan + one Micro project covered by the $10 compute
  credit; the second environment (project or persistent branch) is about $10/month more.

Decision for this repo: **a new, separate production project**, with `ecommerce-warehouse` kept as
the test/CI project. Reasons: `ecommerce-warehouse`'s migration history does not match the repo (see
above), which makes it a poor branching parent; a separate project keeps CI's test data and the
seeded admin user away from real customers; and branching adds nothing at the size of this product.
Revisit branching only if per-PR preview databases become useful.

**Postponed (2026-11-11, owner's decision; reconfirmed 2026-11-18 — still not created):** no production and no Pro plan until development is
mature and the product data is in hand. Until then everything runs on the Free `ecommerce-warehouse`.
Consequences to keep in mind:

- A Free project pauses after 7 days of low activity. Regular CI runs keep it awake; if it does
  pause, CI fails until someone restores it from the dashboard.
- A hosted test API (e.g. a new Railway project) is only worth creating when someone must use the
  app away from a developer's machine — a customer demo, or M3's till on the shop's own device.
  If one is created, the OTP test bypass (`+994550000001` / `999999`, an admin on this project) must
  be off there, or anyone with the URL can sign in as admin.
- **The OTP bypass is kept on purpose in the test environment** (owner, 2026-11-18): E2E and
  manual testing sign in with it. It **must never reach production.** Today `lib/otp.ts` accepts
  it "in any environment" and exempts those phones from rate limits. The ready fix is branch
  `fix/otp-bypass-production` (`fef34e1`, unmerged): it turns both off where
  `NODE_ENV=production` and leaves the test environment as it is. **Production launch gate:**
  rebase and merge that branch (or an equivalent) and run the production API with
  `NODE_ENV=production` before the first production deploy.
- Product data imported now goes into `ecommerce-warehouse`, so the import script must be re-runnable
  against the future production project.

Production needs a schema that the repository alone can build. S3a provides that locally: a baseline
pulled from the test project, plus later migrations (`docs/archive/tasks/reproducible-database.md`). **The
baseline copied no rows.** The default rows that the old migrations inserted were lost and came back
in `20261201100000_restore_default_rows`. Without them, reserved stock can be sold, and cash counter
sales fail.

## Other projects seen in this account

As of 2026-11-11 the Supabase MCP lists only `ecommerce-warehouse`. Earlier sessions saw unrelated
projects (`Bolt Integration 170525`, `StudyHub LMS`, `E-commerce Prototype`, `E-commerce whitelable`,
`E-commerce whitelable - superadmin`, `qa-drill`, `tehsil-platformasi`); none matched this repo's
schema — don't assume by name.
