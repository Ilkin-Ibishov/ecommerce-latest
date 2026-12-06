# Round C fix notes (data integrity)

Code written by AGY (gemini-4-hydrogen-xhigh); committed, rebased on main and verified by the orchestrator.

## Tasks fixed (18)
API-007, API-009, STK-012, ORD-016, ORD-017, STK-022, CAT-025, CAT-027, CAT-014, CAT-023, SHL-017, SHL-010, SHL-016, CNT-012, CNT-014, CNT-021, STK-017, STK-018. Each task file in `docs/archive/admin-panel/` has `## Resolution`.

## Tasks left open
None.

## Migrations added (NOT applied to any hosted database)
`supabase/migrations/20261207000000_atomic_otp_rpcs.sql`, `..000100_find_auth_user_by_phone.sql`, `..000200_set_order_status_release_coupon.sql`, `..000300_stocktake_number_sequence.sql`, `..000400_atomic_catalog_writes_misc.sql`, `..000500_atomic_save_product.sql`, `..000600_atomic_duplicate_product.sql`.
Renumbered twice (from 1506xx, then 1606xx) to follow main's `20261206150000`, `160000`, `160100`. pgTAP files added under `supabase/tests/`: `otp_atomic_limits`, `order_cancel_coupon_release`, `stocktake_number_sequence`, `atomic_catalog_writes`.

## Blocked / Assumptions / Not verified
- pgTAP and `api-integration` need a database; not run locally (CI runs them). AGY reported running `pnpm db:rebuild --skip-api` against a local stack; that was not re-run by the orchestrator.
- `pnpm test:unit` on a loaded PC shows timeout flakes (db-redact, receipts UI, stocktake UI, bulk price modal); the files pass when re-run alone (21/21).
- New SECURITY DEFINER functions use `SET search_path = ''` and service_role-only execution, to match main's function-hardening migrations; the hardening pgTAP was not run locally.

## Tests added or changed
Added: `api-007-cat-025-catalog-rpcs`, `api-009-shl-017-auth`, `cat-014-023-027-ui`, `cnt-012-014-021`, `ord-016-017-coupon-retry`, `shl-010-016-ui`, `stk-012-017-018-022` (store-unit). Changed: `stk-api-routes-guards` (mock for `goods_receipts.limit()`), `cat-wave2c-medium`. Deleted/weakened: none.

## Commands run (orchestrator, final tree)
`pnpm run typecheck` clean; `pnpm run audit:invariants` "All invariant checks passed."; `pnpm run docs:index` 0 files written.
