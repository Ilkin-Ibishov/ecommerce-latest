# Stock phase 1 safety fixes: notes

Six safety fixes from the 2026-12-13 stock audit (AR-01, AR-05, AR-07, AR-12, AR-13, AR-18), on branch
`claude/stock-phase1-safety`. The owner accepted all 16 audit decisions and approved this PR; the cost,
reservation-at-placement and other business gaps are planned as the v1 first slice and are not in this branch.

## What each commit does

| Audit item | Change |
|---|---|
| AR-05 | Stock adjust is owner-only and takes only `manual_adjustment` (either sign) and a negative `damage_write_off` (decision Q4). Opening balance, stocktake and goods receipt keep their own documents. |
| AR-01 | `allow_negative_stock` is read from the movement's own store in `trg_apply_stock_movement` and `decrement_order_stock`. Before, it read one store_settings row with no store filter. |
| AR-07 | An active hold keeps its stock until a person fulfils or releases it (business rule §1). Every availability check stopped skipping holds past `expires_at`; `reservations_view` still labels them `expired` for the owner. |
| AR-12 | Posted goods receipts, stocktakes and counter sales can no longer be edited in place. Triggers allow only the documented status moves; counter sale lines allow only `posted_after_count`. |
| AR-13 | `POST /orders` and the stock adjust route take an optional `Idempotency-Key`. A retry with the same key replays the first result; the same key with a different body gets 409. The checkout page sends one key per attempt. |
| AR-18 | SECURITY DEFINER stock functions refuse another store's rows (`assert_row_in_store`, 42501) before reading them. `rebuild_on_hand` and `recompute_variant_cost` are no longer executable by `store_api`. `POST /orders` no longer returns the database's out-of-stock text. |

`post_stocktake` (20261213153500) is 274 lines because it is the existing function copied whole with two assert
lines added; splitting it would change its body.

## Blocked
None.

## Assumptions
- `decrement_order_stock` falls back to `default_store_id()` when the order row does not exist yet, because
  `place_order` calls it before inserting the order. The fallback is the caller's store from its JWT claims.
- A hold past its date stays `active` in the data; only the label changes. Releasing it stays a person's action.
- The idempotency namespace UUID in `artifacts/api-server/src/lib/idempotency.ts` is new and only scopes ids.

## Not verified
- Integration tests (`artifacts/api-server/tests`) were not run locally; CI runs them.
- The OpenAPI spec and generated client do not document the new optional `Idempotency-Key` header yet.
- `artifacts/api-server/tests/variants-ledger-rls.test.ts` defines its own fake adjust route (line 71) that still
  lets staff post `goods_receipt`. It does not call the real route, so it was left as it is.
- Two findings outside this PR's scope, to file as issues:
  - `get_low_stock_signals` reads `store_settings.low_stock_threshold` with no store filter.
  - `set_product_stock_safe` is SECURITY INVOKER and executable by PUBLIC, anon and authenticated.

## Tests deleted, renamed or weakened
- Deleted: none.
- Renamed: none of the existing tests. The new file first named `reservation_hold_no_expiry.test.sql` became
  `open_holds_block_sales.test.sql` before the first push.
- Changed because the rule they checked changed (none skipped):
  - `adjustment-role-guards.test.ts`: the four cases now check owner-only adjust (staff 403 for every reason,
    document reasons refused, `manual_adjustment` both ways, negative `damage_write_off` only). "allows staff to post operational
    adjustments" was replaced by "forbids staff from every reason with 403".
  - `m2c-reservations-suite.test.ts` Test 4 and `m2c-reservations-availability-view.test.ts`: a hold past its date
    still reduces availability.
  - `reservations.test.sql` C2 and C4: reserved 3, available 2 (was 1 and 4).
  - `reservation_atomic_ops.test.sql` test 11: payment and price change on a hold past its date are accepted
    (was ST017).
  - `admin-product-schemas.test.ts`: the quick stock edit reason is now `manual_adjustment` or `damage_write_off`
    (still trimmed); free text such as "x" is refused. CI caught this one; the file needs the integration env locally.
- New: `negative_stock_per_store`, `open_holds_block_sales`, `posted_document_headers`, `place_order_retry`,
  `stock_rpc_store_asserts` (pgTAP) and `idempotency-key.test.ts` (vitest).

## Commands run (real output, last lines)

`pnpm db:rebuild --skip-api` (exit 0)
```
Store: running pgTAP tests...
Files=45, Tests=474,  3 wallclock secs ( 0.19 usr  0.08 sys +  0.46 cusr  0.25 csys =  0.98 CPU)
Store: running anon probe...
```

`pnpm run typecheck` (exit 0)
```
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

`pnpm test:unit` (exit 0)
```
 Test Files  175 passed (175)
      Tests  1317 passed (1317)
```

`pnpm run audit:invariants` (exit 0, after moving the sale-writing functions out of reservation-named files)
```
All invariant checks passed.
```

Tiers run: typecheck, unit, pgTAP through `db:rebuild`, invariants. Not run: API integration tier.
