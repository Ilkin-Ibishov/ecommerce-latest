# Design note: service role fails closed without a store (#367)

A service-role call that names no store should be refused by the database, not trusted with every store. Read on `main`
at `9ca7854` (2026-12-31); the issue (S16 finding D6, 2026-12-14) still holds, and this note says what changed since.
Tier L (tenant isolation): code waits for the owner's yes on this note.

## Current state
- **Database, unchanged since `20261207230000`.** `trg_guard_store_api_write` (109 tables), `assert_row_in_store` and
  `assert_rows_in_store` check service_role only when `x-store-id` is sent; without it they return early.
- **Already closed by later work:** with claims but no header, `current_store_id()` and `default_store_id()` are NULL,
  so an insert that leaves out `store_id` fails NOT NULL, and RPCs that read only `default_store_id()` see nothing.
- **Still open:** a header-less service-role call can insert a row naming any store, update or delete any store's
  row, and pass the asserts, so an RPC that asserts and then works by id acts on another store.
- **API.** `storeDb(req)`, the auth middlewares, `auth.ts`, `rbac-catalog`, `quota-io` send the header. About 50
  `getAdminSupabase()` calls in 25 files send none. Most do tenant work and filter `.eq("store_id", id)` by hand
  (`otp`, `messaging-credentials`, `whatsapp`, `auth-session`, `seo`, `notifications`). Two are worse:
  `whatsapp.ts` wraps a header-less client in `createStoreDb`, and `queueNotification` (all 4 callers) finds the store
  from the order with a cross-store read and falls back to the first store.
- **Platform.** Cross-store writes touch only `stores`, `store_domains`, `store_signups` and `control_plane.*`,
  none of which has the guard. Writes to guarded tables (provisioning, plan invoices and limits, purge) each act
  on one store, which they know.
- **`ALLOW_DEFAULT_STORE` after #899:** unset means off; only `1`/`true` turns it on, never in production. Its fallback
  (`storeIdOf`, `storeContext`) still sends the first store's header, so it does not touch this backstop.
- **Reads cannot fail closed in the database:** service_role has BYPASSRLS. Reads stay guarded in the API only.

## Options
| | What | For | Against |
|---|---|---|---|
| **A (pick)** | No header under service_role: the guard and both asserts raise `42501`. One-store platform work sends that store's id. | One rule, no new trusted input; today's platform code already fits | A future cross-store job on a guarded table must work store by store |
| B | The issue's idea: a platform marker header lets service_role skip the checks | Flexible for cross-store jobs | A second trusted header, as easy to add by mistake as to forget the store |
| C | API only: typed client and invariant, no migration | No deploy-order risk | D6 stays open in the database |

A is the smallest change that closes D6, and it uses the API change that C would need anyway.

## Design (A)
1. **API, PR 1.** One internal factory makes the service client. `getAdminSupabase(scope)` takes a
   uuid-checked store id or `PLATFORM_SCOPE` (one function, so test mocks stay valid), the only header-less client: host lookup (`storeContext`,
   `request-store`, `store-origins`, `seo` resolve, `store-by-host`), `public-signup`, `routes|lib/platform` cross-store
   reads, the `requireUser` cross-store check, `store-metrics` lookup. The `admin-client-allow-list` invariant lists where
   `PLATFORM_SCOPE` may appear and flags a call with no scope. `queueNotification` takes a required `storeId`, so `storeOfOrder` and its fallback go.
   Provisioning, plan I/O and purge send the target store.
2. **Database, PR 2.** One migration replaces the three functions, from their latest bodies, signature and grants
   kept: `service_role` with a missing or malformed header raises `42501` (`service role call without a store`). No-claims
   sessions (migrations, SQL Editor, pgTAP setup) and `store_api` are unchanged. Applies to empty and filled databases
   alike: it changes functions only.
3. **Order.** PR 2 merges only after the test API runs PR 1 (manual Railway deploy), because `host-migrate` applies
   it to test at once. Production: the API before the migration in the same promotion.

## Test plan
- pgTAP: `store_api_write_guard` "service_role may still write any store" becomes a `throws_ok`. New cases:
  no header raises on insert, update, delete and both asserts; malformed header raises; unguarded `stores` still
  writable; no-claims session still writes. `audit_log_store_from_row` and `s2_roles` setup send a header.
- Unit: `getAdminSupabase("")` and a non-uuid throw; the invariant rejects header-less calls outside its list.
- Integration: the isolation matrix and cross-id fixtures (now `serviceClient(null)`) use one client per store; a
  header-less write to a guarded table gets 403/42501. Full CI on PR 2.
- Test env after deploy: OTP sign-in, WhatsApp settings save, shipped notice, provision and purge a test store.

## Not verified
Nothing run against a database here; the facts come from reading the code and `schema.snapshot.txt`.
