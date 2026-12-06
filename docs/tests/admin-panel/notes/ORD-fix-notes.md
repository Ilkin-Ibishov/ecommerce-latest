# ORD Wave 1 Fix Notes (Critical + High)

Branch: `fix/admin-ord-ch` (base: `claude/magaza-admin-panel-issues-dec719`)

## Commits

1. `4d21821` — `fix(ord): enforce atomic order status transitions and restock (ORD-002, ORD-003, API-004)`
2. `7cda7f0` — `fix(ord): make reservation create, payment, and price updates atomic (ORD-005, API-005, API-002, API-006)`
3. `8899af2` — `fix(ord): load CreateDepositModal variants via counter lookup (ORD-001)`
4. `68deb8a` — `fix(ord): preserve untouched fields on coupon PATCH and surface DB errors (ORD-004, API-006)`
5. `442e53e` — `docs(ord): close fixed Wave 1 tasks and record fix notes (ORD-001..005, API-004, API-005)`
6. Follow-up audit-fix commit (this commit) — addresses adversarial review findings: expired reservation guards in `record_reservation_payment`/`update_reservation_price`, step-by-step `ORD-003` transitions in `delivery-cost.serial.test.ts`, fee+status transition pre-check in `orders.ts`, 2-decimal rounding in `ReservationsPage.tsx`, and `saving` close guard in `CreateDepositModal.tsx`.

## Tasks Fixed

- **ORD-001** (`Status: fixed`): `CreateDepositModal.tsx` now queries `GET /admin/counter/lookup?q=` behind a debounced search input with stale-response sequencing, lookup error alert (`role="alert"`), form reset on close/submit, `agreedPrice` update on variant selection, and IME-safe `Enter` handling (`isComposing || keyCode === 229`).
- **ORD-002** (`Status: fixed`): Added `public.set_order_status(uuid, public.order_status, uuid)` (`SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only) locking the order `FOR UPDATE`, writing `order_status_history` atomically, skipping `track_stock = false` variants (never raising `ST030`), writing non-null `actor_id` and `recompute_variant_cost`, and enforcing idempotency via `NOT EXISTS` on `stock_movements` (`reference_type = 'order'`, `reason = 'customer_return'`). Wired `PATCH /admin/orders/:id/status` via `setOrderStatus` in `rpc.ts`.
- **ORD-003** (`Status: fixed`): Added shared canonical order transition maps in `artifacts/api-server/src/lib/order-status.ts` and `artifacts/store/src/lib/order-status.ts` matching `public.set_order_status` (`pending -> phone_verified | cancelled`, `phone_verified -> courier_assigned | cancelled`, `courier_assigned -> shipped | cancelled`, `shipped -> delivered | refused_at_delivery`; `delivered`, `refused_at_delivery`, `cancelled` terminal). `OrderDetailPage.tsx` limits the `<select>` to `[order.status, ...getAllowedNextStatuses(order.status)]`, disables controls on terminal states, and warns on any restocking status (`cancelled` / `refused_at_delivery`).
- **API-004** (`Status: fixed`): Closed via `ORD-002` + `ORD-003` (`set_order_status` `FOR UPDATE` lock, transition enforcement returning `ST052` -> HTTP 409, and single-restock idempotency check).
- **ORD-004** (`Status: fixed`): `PATCH /admin/coupons/:id` (`coupons.ts`) now builds updates solely from keys present in `req.validatedBody` (`buildCouponPatchPayload`), preserving `max_uses_per_user`, `scope`, `scope_ids`, `starts_at`, and `expires_at`. `CouponsPage.tsx` `toggleActive` sends only `{ is_active }` and `handleSave` preserves unedited fields in local state while checking `res.ok` on all reads/writes.
- **ORD-005** (`Status: fixed`): Added locking `SECURITY DEFINER` RPCs `create_reservation`, `record_reservation_payment`, and `update_reservation_price` (`FOR UPDATE`, `SET search_path = ''`, `service_role`-only). Wired `reservations.ts` via `rpc.ts`, made `POST /admin/reservations/:id/release` conditional on `status = 'active'` (409/404), and added `writeAudit` after every successful mutation. `ReservationsPage.tsx` disables `"Pay & Collect"`, `"Pay"`, and `"Record Payment"` while in flight and upgrades the payment modal to `@/components/ui/dialog`.
- **API-005** (`Status: fixed`): Closed via `ORD-005` atomic locking RPCs and 409/400/404 RPC error mapping.

## Tasks Left Open (Partial / Out of Round Scope)

- **API-002** (left `Status: open`): Fixed the `reservations.ts` part (`removed` private `requireStaffOrAdmin` copy selecting `users.name`; uses shared `middlewares/requireStaffOrAdmin.ts` selecting `role` and `ownerOnly`; verified zero `users(name)`/`products(title)` selects in all ORD routers). Stocktake, stocktake-line, receipt, and `orders.admin_notes` (Draft PR #57) parts belong to other rounds.
- **API-006** (left `Status: open`): Fixed all write error handling in ORD routers (`coupons.ts` POST/PATCH/DELETE `.select("id").maybeSingle()` + 404/409/400/500 + audit only on success; `orders.ts` status RPC error checks; `reservations.ts` RPC error checks + conditional release). Left `PATCH /admin/orders/:id/notes` untouched per Draft PR #57 ownership; other area routers belong to CAT/CNT/STK rounds.
- **Medium / Low ORD tasks (`ORD-006`..`ORD-020`, `API-008`)**: Deferred per Wave 1 (Critical + High) scope.

## Migrations & pgTAP Tests Added

- `supabase/migrations/20261205120000_set_order_status_rpc.sql` — defines `public.set_order_status(uuid, public.order_status, uuid)` (referenced baseline definitions in `supabase/migrations/20261130061537_remote_schema.sql` for `increment_stock`, `decrement_order_stock`, `set_order_delivery_fee`, `trg_apply_stock_movement`, and `supabase/migrations/20261130070200_restore_variant_cost_basis_guards.sql` for `recompute_variant_cost`; also verified `supabase/schema.snapshot.txt` constraints/columns).
- `supabase/migrations/20261205120100_atomic_reservation_rpcs.sql` — defines `public.create_reservation`, `public.record_reservation_payment`, and `public.update_reservation_price` (referenced `fulfil_reservation` and `reservations` schema in `20261130061537_remote_schema.sql` and `supabase/schema.snapshot.txt`).
- `supabase/tests/order_status_transitions.test.sql` (20 assertions)
- `supabase/tests/reservation_atomic_ops.test.sql` (22 assertions; includes expired `status = 'active'` checks for `record_reservation_payment` and `update_reservation_price`)

## Tests Added / Changed / Deleted

- **Deleted / Renamed / Weakened from `claude/magaza-admin-panel-issues-dec719`:** None. (The superseded WIP commit's single `ord-ui-components.test.ts` file was split into `ord-deposit-modal.test.ts`, `ord-order-detail-status.test.ts`, and `ord-reservations-page.test.ts` so every new file stays under 200 lines.)
- **Changed (`artifacts/api-server/tests/serial/delivery-cost.serial.test.ts:223-250`):**
  - `"courier_assigned, shipped and delivered are each refused while the fee is NULL, and accepted once it is 0"` — updated to transition step-by-step (`pending -> phone_verified -> courier_assigned [409 delivery_fee_required when fee NULL; 200 once fee 0.00] -> shipped -> delivered`) per `ORD-003` state machine (all `delivery_fee_required` and `0.00` assertions preserved).
  - `"cancelled and refused_at_delivery are reachable along the valid status transition path"` (formerly `"cancelled and refused_at_delivery are reachable with the fee still NULL"`) — keeps `pending -> cancelled` with NULL fee and transitions `order2` step-by-step `pending -> phone_verified -> courier_assigned (0.00 fee) -> shipped -> refused_at_delivery` (`200`).
- **Added (`artifacts/store/src/__tests__/`):**
  - `ord-coupons-patch.test.ts` (6 tests): `buildCouponPatchPayload`, partial PATCH preserving unrelated fields, 404/409/500 error mapping without audit on PATCH/POST/DELETE.
  - `ord-coupons-page.test.ts` (2 tests): UI coupon edit preserves `max_uses_per_user`/`scope`/`starts_at` and toggle sends `{ is_active }`; failed PATCH displays alert and keeps form open.
  - `ord-order-status-transitions.test.ts` (8 tests): API/store transition map parity, allowed/disallowed transitions, `PATCH /admin/orders/:id/status` error mapping (`ST052`, `ST053`, `22P02`, `XX000`), pre-validation rejecting fee+disallowed status with `409` before `set_order_delivery_fee`, actor & restock audit.
  - `ord-order-detail-status.test.ts` (2 tests): terminal cancelled select disabled with no transitions; pending order allowed options, restock warning, and error alert.
  - `ord-reservations-api.test.ts` (6 tests): `requireStaffOrAdmin` `role` select (`API-002`), `create_reservation` (`ST014` -> 409), `record_reservation_payment` (`ST019` -> 409 + audit), `update_reservation_price`, `fulfil` (`ST015` -> 400), `release` (409 on non-active + audit).
  - `ord-reservations-page.test.ts` (3 tests): `"Record Payment"` and `"Pay & Collect"`/`"Pay"` in-flight disabling, failure alert, and 2-decimal shortfall/max rounding (`10.30 - 10.10` -> `0.2`).
  - `ord-deposit-modal.test.ts` (4 tests): `"CreateDepositModal creates a deposit via /admin/counter/lookup"`, failed lookup alert, variant change price update + IME-safe Enter handling, and blocking dialog close while `saving` is true.
- **Added (`supabase/tests/`):**
  - `order_status_transitions.test.sql` (20 pgTAP assertions)
  - `reservation_atomic_ops.test.sql` (22 pgTAP assertions)

## Blocked / Assumptions / Not Verified

### Blocked
- **Local database rebuild & pgTAP tests (`pnpm db:rebuild --skip-api`, `supabase/schema.snapshot.txt` update):** Blocked in this environment because `com.docker.service` (Docker Desktop Service) is `Stopped`, `Start-Service com.docker.service` fails with `Cannot open com.docker.service service on computer '.'` (requires elevation/desktop session), and `docker info` fails on `npipe:////./pipe/dockerDesktopLinuxEngine`. Consequently `supabase/schema.snapshot.txt` could not be regenerated locally and pgTAP tests have not been executed against Postgres yet.

### Assumptions
- Restocking on `cancelled` and `refused_at_delivery` uses existing `public.stock_movement_reason` value `'customer_return'` with `reference_type = 'order'`, non-null `actor_id`, and distinguishing `note` (`'Order cancelled'` / `'Refused at delivery'`) so `public.recompute_variant_cost` resolves the original `online_sale` unit cost cleanly.
- `ORD-005`: kept running `reservations.paid_amount` + `audit_log` rows instead of introducing a new installment ledger table.
- `artifacts/api-server/src/lib/rpc.ts`: kept existing `as any` casts on pre-existing RPC wrappers (`decrementStockSafe`, `decrementOrderStock`, `incrementStock`, `setProductStockSafe`, `fulfilReservation`); used a typed `RpcCaller` helper (`as unknown as RpcCaller`) for the 4 new RPC wrappers so zero `as any` lines were added.
- `pnpm install --frozen-lockfile` succeeded after prepending Git for Windows `usr/bin` (`sh.exe`) to `PATH`; `modern-web-guidance` ran via `pnpx modern-web-guidance@latest` (`dialog`, `light-dismiss-a-dialog`, `forms`, `ime-safe-enter-submit`).

### Not Verified
- `api-integration`, `serial`, and Playwright E2E test tiers (require live Supabase credentials and running API server; `pnpm test:unit` only ran `store-unit` and `env-validation`).
- Live execution of `20261205120000_set_order_status_rpc.sql`, `20261205120100_atomic_reservation_rpcs.sql`, `order_status_transitions.test.sql`, and `reservation_atomic_ops.test.sql` (blocked on Docker above).
- Visual browser verification of `CreateDepositModal`, `CouponsPage`, `OrderDetailPage`, and `ReservationsPage` (verified via jsdom unit tests only).

## Verification Outputs

### `pnpm run typecheck`

```text
> workspace@0.0.0 typecheck C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-ORD-Wave-1-Fix-Builder-self-926efff2
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-ORD-Wave-1-Fix-Builder-self-926efff2
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm test:unit -- --maxWorkers=2`

```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-ORD-Wave-1-Fix-Builder-self-926efff2
> vitest --run --project store-unit --project env-validation "--maxWorkers=2"

 DEPRECATED  The workspace file is deprecated and will be removed in the next major. Please, use the `test.projects` field in the root config file instead.

 RUN  v3.2.6 C:/Users/user/.gemini/antigravity/worktrees/11751c33-9a77-4588-a417-32900fc3ae8e/subagent-ORD-Wave-1-Fix-Builder-self-926efff2

 ✓  store-unit  src/__tests__/ord-reservations-api.test.ts (6 tests) 48ms
 ✓  store-unit  src/__tests__/ord-order-status-transitions.test.ts (8 tests) 34ms
 ✓  store-unit  src/__tests__/ord-coupons-patch.test.ts (6 tests) 40ms
 ✓  store-unit  src/__tests__/ord-coupons-page.test.ts (2 tests) 843ms
 ✓  store-unit  src/__tests__/ord-deposit-modal.test.ts (4 tests) 1977ms
 ✓  store-unit  src/__tests__/ord-reservations-page.test.ts (3 tests) 823ms
 ✓  store-unit  src/__tests__/ord-order-detail-status.test.ts (2 tests) 482ms
 ... (all 89 files passed; see summary below)

 Test Files  89 passed (89)
      Tests  885 passed (885)
   Start at  10:53:56
   Duration  105.80s (transform 5.13s, setup 0ms, collect 31.61s, tests 40.02s, environment 38.19s, prepare 44.31s)
```

*(Note: `--maxWorkers=2` was used per runbook guidance to avoid parallel CPU starvation timeouts; all 89 files / 885 tests in `store-unit` and `env-validation` passed.)*

### `pnpm run audit:invariants`

```text
> workspace@0.0.0 audit:invariants C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-ORD-Wave-1-Fix-Builder-self-926efff2
> node scripts/audit/check-invariants.mjs

ok    ledger-only-stock-writes         0 total, 0 new
ok    rls-on-new-tables                0 total, 0 new
ok    no-silent-skips-in-migrations    0 total, 0 new
ok    no-has-variants-flag             0 total, 0 new
ok    no-customer-industry-naming      0 total, 0 new
ok    reservations-are-not-movements   0 total, 0 new
ok    on-hand-repair-setting-isolation 0 total, 0 new
ok    no-direct-variant-costs-writes   0 total, 0 new
ok    no-cost-column-on-staff-tables   0 total, 0 new
ok    no-private-columns-on-anon-grants 0 total, 0 new
ok    no-expected-quantity-on-staff-endpoints 0 total, 0 new
ok    security-definer-service-role-privileges 0 total, 0 new
ok    no-client-insert-policy-on-stock-movements 0 total, 0 new
ok    stocktake-mutations-check-draft-status 0 total, 0 new
ok    no-on-hand-reads-on-storefront   0 total, 0 new
ok    no-sensitive-columns-in-exposed-views 0 total, 0 new
ok    no-client-writes-on-counter-sale-payments 0 total, 0 new
ok    post-counter-sale-writes-payments 0 total, 0 new
ok    no-non-tracked-variant-movements 0 total, 0 new
ok    signals-have-one-derivation      0 total, 0 new
ok    no-undispatched-notification-type 0 total, 0 new
ok    i18n-keys-exist-in-dictionaries  0 total, 0 new
ok    no-auth-metadata-role-reads      0 total, 0 new
ok    role-written-only-by-users-route 0 total, 0 new
ok    m4b-no-functions-on-stock-or-sales 0 total, 0 new
ok    no-client-grants-on-admin-inbox-seen 0 total, 0 new
ok    delivery-fee-azn-writers         0 total, 0 new
ok    total-azn-writers                0 total, 0 new
ok    no-coalesce-delivery-fee         0 total, 0 new
ok    delivery-fee-single-source       0 total, 0 new
ok    orders-status-writers            0 total, 0 new

All invariant checks passed.
```

### `pnpm db:rebuild --skip-api` (Blocked)

```text
> workspace@0.0.0 db:rebuild C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-ORD-Wave-1-Fix-Builder-self-926efff2
> node scripts/db/rebuild.mjs "--skip-api"

Control plane: starting...
Command failed with exit code 1
{"_tag":"Error","error":{"code":"LocalDbRunningError","message":"failed to inspect service: failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.","suggestion":"Docker Desktop is a prerequisite for local development. Follow the official docs to install: https://docs.docker.com/desktop"}}

Control plane: stopping...
Command failed with exit code 1
{"_tag":"Error","error":{"code":"StopListError","message":"failed to list containers: failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified."}}

Control plane start failed
 ELIFECYCLE  Command failed with exit code 1.
```
