# Reproducible database: seed variants — notes

Implementation notes for S3a: seeding product variants and initial inventory through the stock ledger in `scripts/seed-test-data.ts`.

## What changed

### 1. `scripts/seed-test-data.ts`
- Added variant and stock ledger seeding under section `// 1b.` immediately after the `products` upsert (`// 1.`) and before `product_translations` (`// 2.`).
- Runs only for `test-product-1` (via `products.filter((p) => p.slug === "test-product-1")`), because the tests use only `test-product-1` and ledger rows on the shared hosted test project cannot be deleted. Products 2 and 3 get no variant, so on a new database they cannot be sold.
- For `test-product-1` (`p`, with `productId = productMap.get(p.slug)` and `seedSku` as `` `${p.sku}-V1` ``):
  - Reads existing variants (`id, sku, on_hand`) for `productId` from `product_variants`.
  - If none exist, inserts a single default variant (`product_id: productId`, `sku: seedSku`, `price: p.price`, `on_hand: 0`, `unit_of_measure: "pcs"`, `is_default: true`) and reads back `id, sku, on_hand`. If any variants already exist, inserts nothing.
  - Locates the variant matching `seedSku`. If missing, skips (its variants are not the seed's).
  - If `on_hand` is not 0 (compared via `Number(targetVariant.on_hand)` to handle numeric strings from PostgREST), skips.
  - Counts `stock_movements` rows for `targetVariant.id` using `.select("id", { count: "exact", head: true })`. If `count` is `null`, throws an error (never treats an unknown count as 0). If `count > 0`, skips (even though `on_hand` is 0, indicating the variant sold out, preventing duplicate stock addition).
  - Inserts one `stock_movements` ledger row (`variant_id: targetVariant.id`, `quantity_delta: p.stock`, `reason: "opening_balance"`, `reference_type: "manual"`, and note `"Initial stock seeded by seed-test-data"`). `actor_id` is omitted because it is nullable and no user runs the seed.
- Added explanatory comment placed above the loop stating:
  - only `test-product-1` gets a variant and stock, because the tests use only it and ledger rows on the shared hosted test project cannot be deleted;
  - a variant with the seed's SKU, `on_hand` 0 and no movements gets the opening movement, which also finishes a run that stopped between the two inserts;
  - any other existing variant is left alone: another SKU is not the seed's, and for one with stock or movements, adding stock would count it again when CI reruns the seed.
- Removed step numbers from comments inside the loop and restored original section numbering `// 2.` through `// 6.` for subsequent sections.
- Checks `error` after each Supabase call and throws on failure.
- Never updates, upserts, or deletes a variant or movement row; never writes `on_hand` other than 0 upon variant insert.
- Does not write `variant_costs` (respecting `no-direct-variant-costs-writes`).
- Leaves `products` upsert and its `stock` column intact.
- Preserved the final summary console log line including the counts of variants created and opening movements created.

### 2. `artifacts/api-server/tests/orders.test.ts`
`orders.test.ts` ends up unchanged. Round 1 edited a comment preceding the `test-product-1` query in `beforeAll` regarding variant presence, and round 2 restored the file exactly to commit `735615c` (`git diff 735615c -- artifacts/api-server/tests/orders.test.ts` prints nothing). The comment that products 2 and 3 have no variant stays true.

### 3. Shared hosted test project safety
CI runs this seed against a shared hosted test project on every run. It must be safe to run again: it must never add the same stock twice, and never change a variant that was there before. There, `test-product-1` already has the variant `TST-001-V1`, with movements and its own quantity. Ledger rows on the shared hosted test project cannot be deleted.
A variant with the seed's SKU, `on_hand` 0 and no movements gets the opening movement, which also finishes a run that stopped between the two inserts.
Any other existing variant is left alone: another SKU is not the seed's, and for one with stock or movements, adding stock would count it again when CI reruns the seed.

## Tests touched

None.
No test was deleted, renamed, weakened, or skipped. `orders.test.ts` ends up unchanged: round 1 edited a comment there and round 2 restored the file.

## Deviations

Scope change from round 1: the variant and opening movement are now created for `test-product-1` only, rather than for each entry in `products`. The tests use only `test-product-1`, and ledger rows on the shared hosted test project cannot be deleted. Products 2 and 3 get no variant, so on a new database they cannot be sold. Correspondingly, `artifacts/api-server/tests/orders.test.ts` was restored to commit `735615c`.

## Command output

### `pnpm run typecheck`
```
> workspace@0.0.0 typecheck C:\Users\user\Documents\ecommerce-latest\.claude\worktrees\s3a-seed-38e009
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\Documents\ecommerce-latest\.claude\worktrees\s3a-seed-38e009
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```
Exit code: 0.

### `pnpm test:unit`
```
> workspace@0.0.0 test:unit C:\Users\user\Documents\ecommerce-latest\.claude\worktrees\s3a-seed-38e009
> vitest --run --project store-unit --project env-validation

 DEPRECATED  The workspace file is deprecated and will be removed in the next major. Please, use the `test.projects` field in the root config file instead.

 RUN  v3.2.6 C:/Users/user/Documents/ecommerce-latest/.claude/worktrees/s3a-seed-38e009

 Test Files  79 passed (79)
      Tests  805 passed (805)
   Start at  19:49:29
   Duration  113.12s (transform 93.05s, setup 0ms, collect 252.61s, tests 123.11s, environment 82.52s, prepare 461.25s)
```
Exit code: 0.

### `pnpm run audit:invariants:strict`
```
> workspace@0.0.0 audit:invariants:strict C:\Users\user\Documents\ecommerce-latest\.claude\worktrees\s3a-seed-38e009
> node scripts/audit/check-invariants.mjs --strict

ok    ledger-only-stock-writes         0 total, 0 new
ok    rls-on-new-tables                0 total, 0 new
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
Exit code: 0.

## Blocked / Assumptions / Not verified

- **Blocked:** None.
- **Assumptions:** PostgREST may return numeric values as string representations; `Number(...)` is used to compare `on_hand`.
- **Not verified:**
  - The seed was not run on any database (local or hosted); per prompt rules, the reviewer runs it against a local database.
  - Integration and E2E tests were not run.
  - CI does not prove any of this.
