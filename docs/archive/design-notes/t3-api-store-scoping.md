# Design note: T3 API store scoping

Status: for review. Written 2026-12-06. Spec: `docs/archive/tasks/shared-multi-tenancy.md` §4.2 (T3).
Checklist: `/mnt/project-files/multi-tenancy/gap-checklist.md` §3. Owner: Ilkin wants multi-tenancy fully finished.
Scope: `artifacts/api-server` only. Not touched: auth/OTP/WhatsApp files (other thread), admin UI, migrations (DB thread).

## 1. Problem (read from code)

- 32 files call `getAdminSupabase()` (service role, bypasses RLS). About 470 `.from(` calls and 31 `.rpc(` calls run with no
  store filter, so every route reads and writes the whole database.
- 53 tables carry `store_id NOT NULL DEFAULT <first store>` (`130100`). A write that omits `store_id` lands silently in store 1.
- `STORE_ID` env is read in `platformStatus.ts:59`, `quota-io.ts:50`, `store-metrics.ts:50`.
- `requireAdmin` (two copies: `middlewares/requireAdmin.ts`, `lib/supabase.ts`) checks `users.role` only.

## 2. Design

### 2.1 Store context middleware (`middlewares/storeContext.ts`, new)
Runs on `/api` before the routers. Sets `req.store = { id, slug, status }`.
- The API lives on another host than the storefront (Railway vs `*.ilk-electronics.xyz`), so the API's own `Host` header is useless.
  Source order: `X-Store-Host` header sent by the storefront (it already knows `window.location.host`), then the `Origin` host.
- Lookup: `store_domains` (verified, hostname) joined to `stores`, as `store-by-host.ts` does. In-process cache is not used
  (AGENTS.md: no caching); it is one indexed query per request.
- Unknown host: 404 `Store not found`. Store not `active`: 403 (except `provisioning` allowed for the signup routes).
- Exempt (no store): `/health`, `/public/store-by-host`, `/platform/*` and `store-metrics` (service credentials; they take the store
  from the credential or the body, see 2.4), signup routes.
- Fallback for tests and local dev only (`NODE_ENV !== production`): if no host header, use `DEFAULT_STORE_ID` env
  (replaces `STORE_ID`). In production an unresolved host is always an error.

### 2.2 Store-scoped DB handle (`lib/store-db.ts`, new): `storeDb(req)`
A thin wrapper over the admin client. `.from(table)` on a store-scoped table returns a builder where
- `select/update/delete` automatically add `.eq("store_id", id)`;
- `insert/upsert` set `store_id` on every row and throw if a row carries another store id; `upsert` conflict targets are checked
  against the composite keys (`store_settings (store_id,key)` etc.);
- tables not in the scoped list (`stores`, `store_domains`, platform tables) are refused, so they need a visible
  `getAdminSupabase()` call.
The scoped table list is a single constant generated from `130100` (53 names, `schema-verifier` checks it) plus a unit test that fails
if a migration adds a `store_id` table that is missing from the list.

Trade-off: the alternative is editing 470 call sites by hand to add `.eq("store_id", ...)`. That is bigger, easy to miss one, and
reviewers cannot prove completeness. The wrapper makes the filter structural and keeps call-site diffs small
(`getAdminSupabase()` -> `storeDb(req)`). It is the "fallback: filter on every request" option from the spec, and it is the only
option that works today; the `store_api` role/RLS path (spec §4.2, unverified on hosted) can be layered underneath later without changing routes.
Limit: a join through PostgREST (`select("..., other(*)")`) is filtered only on the root table. The composite FKs from T1
(`(store_id,id)`) guarantee joined rows belong to the same store, so this is safe; the matrix test covers it.

### 2.3 RPCs
21 distinct functions are called (list in the PR). Most take no store argument. Until the DB thread adds `p_store_id`, each RPC
goes through `storeDb(req).rpc(name, args)`, which only accepts names in a registry that says `storeAware: true|false`.
Unaware RPCs stay callable only for the first store (guard: `req.store.id === DEFAULT_STORE_ID`, else 501) and the PR lists them as
**Blocked** on the DB thread. When the DB thread ships the signatures, flip the flag and pass `p_store_id`.

### 2.4 Auth and admin
- One `requireAdmin`/`requireStaffOrAdmin`/`requireUser`: after validating the token, load `users` by `(id, store_id = req.store.id)`.
  A user of another store gets 403, even with a valid token and admin role. The duplicate `requireAdmin` in `lib/supabase.ts` is deleted.
- Platform/service routes (`store-metrics`, `quota-io`, `platformStatus`): store comes from the request context or an explicit
  argument; `STORE_ID` env is removed. `quota-io` becomes `quota(storeId)`.

### 2.5 DEFAULT removal
Not in this thread's scope (migration). After every route passes `store_id` explicitly, the DB thread adds a migration dropping the
DEFAULT. I list it as a hand-off item and add a test that every insert helper sets `store_id`.

### 2.6 Invariant and tests
- `scripts/audit/check-invariants.mjs`: `getAdminSupabase` allow-list. Only `lib/supabase.ts`, `lib/store-db.ts`, `store-by-host`,
  `storeContext`, `platform/*`, `control-plane-supabase`, `index.ts` may import it; any other file fails the audit.
- Unit tests for `storeDb` (filter, injection, mismatch rejection, refused table) run offline.
- Route matrix test (`api-integration`, runs in CI only): list routes from the router, create two stores with data, call every
  route with store A host + store B ids and expect 404/empty/403, and spoofed `X-Store-Host` with a store A token expects 403.
  Never claimed as passed locally.

### 2.7 Alignment with the DB contract (PR 89, `multi-tenancy-t2.md`)
DB side adds role `store_api` and `current_store_id()`, `is_store_admin(store_id)`, `jwt_store_id()`, `header_store_id()`.
Contract: a `store_api` token carries a `store_id` claim; anonymous reads take the store from an `x-store-id` header; signed-in
users always use `users.store_id`. `storeContext` resolves the host to `req.store.id`, then every Supabase client built from the
request (`getSupabase(token)` and later `storeDb`) sends `x-store-id: <req.store.id>`. The `storeDb` filter stays as the first
layer; RLS is the second. Not verified: I have not read PR 89 itself, only the relayed summary; I will check the exact header
name and claim before coding PR T3-1.

## 3. PR plan (small, by route group, merged with a merge commit after CI is green)

| PR | Contents |
|---|---|
| T3-1 | `storeContext`, `storeDb`, scoped-table list + unit tests, invariant allow-list (initially listing all current files), STORE_ID removal, unified auth guards, no route moved yet |
| T3-2 | Public catalogue: products, categories, search, banners, brands, size-guides, pages, site-settings, bootstrap |
| T3-3 | Customer: cart, wishlist, comments, profile, orders, coupons |
| T3-4 | Admin: products, product-images, categories, banners, brands, settings, users, suppliers, coupons, orders, dashboard, margins |
| T3-5 | Inventory: inventory, receipts, stocktakes, counter-sales, reservations, signals (RPC-heavy; depends on DB thread) |
| T3-6 | Route matrix test, shrink allow-list to the final set |

Each PR rebases on main first because the admin-fix PRs are in flight; only API files change, so conflicts with them are unlikely.
Mechanical call-site edits go to subagents on `flash`; SQL/auth/money review uses `pro` per `docs/agent-workflow.md`.

## 4. Questions for review
1. Store source: `X-Store-Host` header first, `Origin` second. OK? (Requires a one-line change in the storefront fetch wrapper; I will not touch admin UI.)
2. Unaware RPCs return 501 for non-first stores until the DB thread ships `p_store_id`. OK?

## Blocked / Assumptions / Not verified
- Blocked: RPC store parameters (DB thread). `store_api` role on hosted Supabase (unverified, not needed for this design).
- Assumptions: the storefront can add one header to its API client; `stores.status` values are `provisioning|active|...` as read in `store-by-host.ts`.
- Not verified: exact status enum; whether any route legitimately needs cross-store reads (platform routes assumed the only ones);
  nothing was run, this note is a read-only analysis of main at fbdf0f1.
