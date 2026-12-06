# Project status: current state only

Last updated: 2026-12-06 (docs cleanup). This file is the entry point for a new session and stays under 5 KB.
Decisions already made: `docs/decisions.md`. Process: `docs/agent-workflow.md`. Superseded handoffs are in git
history only, under commit `e652571` (the last `main` that had them).

## Where things stand

- **`main` is at `e652571`** (#70). Before you trust this file, check that `git rev-parse origin/main` matches.
  CI on `e652571` is green except `unit`, which failed once on `stk-receipts-ui.contract.test.ts:117`, a receipt-line
  URL assertion (run `47671610833`). The same code passed `unit` on #71, so the test is order- or timing-dependent.
- **Merged today:** admin waves 1–2C (#62, #64–#66), S3b with a per-run local Supabase in CI (#68), and shared
  multi-tenancy T0 (#69) and T1 (#70), which added `stores`, `store_id`, composite FKs and store-scoped uniqueness.
- **Test deployment:** Railway API plus Vercel `https://ecommerce-latest-six.vercel.app`, last redeployed from
  `63bccd2`. Redeploy steps: `docs/knowledgebase/test-deployment.md`. **No production project exists.**
- Nothing is running: no builder, no sub-agent, no local stack.

## Do this first

1. Find why `stk-receipts-ui.contract.test.ts:117` fails only sometimes. Do not just re-run it.
2. **Hosted test project `jcvsnoiacrknzejouxah`:** apply the pending migrations with the owner's login, running
   `db push --dry-run` first. Pending: `20261206120000_guard_posted_document_lines`,
   `20261206120100_harden_variant_staff_rls` and the four T1 migrations `20261206130000`–`130300`. None of them is
   confirmed applied. Run `supabase logout` afterwards.
3. Then choose one: **T2** of `docs/tasks/shared-multi-tenancy.md` (identity, RLS, functions, views, storage), or
   **admin panel wave 2D**: 56 open findings in `docs/tests/admin-panel/README.md`, run as 2–3 small `flash` rounds.

## Waiting on the owner

1. Compare the extended catalog on the test project (read-only, S3a audit finding 4). Confirm the old Supabase
   GitHub integration (`pnzhfqgrlcmwjzcdduxh`) is disconnected.
2. Replace the `google-developer-knowledge` API key, which `agy mcp list` printed. Never run that command again.
3. Yes or no: may staff record the delivery fee? That needs staff to read orders, which are admin-only today.
4. The `AnnouncementBar` text after the 100 AZN message goes.
5. Three M4 minors that need migrations: a reservation guard for non-tracked variants, `FOR UPDATE` on the
   `track_stock` read, and an `'in_progress'` stocktake status.
6. Product decisions: the date floor for "not selling", the dashboard `stock < 10` banner (SHL-010), and a city or
   region field on orders.
7. Before production: find the origin of `ensure_rls`, review the `anon`/`authenticated` grants (including
   `TRUNCATE`), create a Pro Supabase project and an API host, and run with `NODE_ENV=production`. By T4: the
   platform domain.
8. The Railway trial ends around 2027-01-03. Switch to the Free plan before then.
9. On the test project: `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';`.

## Open engineering items

1. **`track_stock`:** the minor-10 race in unlocked writers. `increment_stock`, `fulfil_reservation` and goods
   receipts raise ST030 for non-tracked lines instead of skipping them. Invariant
   `no-non-tracked-variant-movements` misses schema-qualified triggers.
2. `chk_orders_fee_before_dispatch` is `NOT VALID`. A legacy dispatched order with a NULL fee refuses every write.
   Decide before the first real import.
3. `m4-stock-signals.unit.test.ts:67-92,219-256` tests copies of the logic. Move those cases to the integration tier
   against the RPCs.
4. Small items: `search_products` fails on several words; four `coupons.test.ts` tests always skip; the cast at
   `cart.ts:55-60` is no longer needed; `fix-category-links.mjs` and `seed-catalog.mjs` write `__category` rows; the
   OTP send logs failures only; the admin KPI cards overflow on narrow screens.

## Business blockers (not engineering)

1. Nobody owns the names, prices and photos for the 500 products. The site cannot launch empty.
2. No design-partner agreement is signed and no monthly price is set.
3. The self-serve "Create your own store" homepage is not built. It follows T5
   (`docs/planning/self-serve-store-creation.md`, §10 holds six owner decisions).
