# Admin Fix Round A — Security and Errors

Branch: `claude/admin-fix-a-security-and-errors`

## Tasks fixed

| ID | Summary | Commit |
|---|---|---|
| `API-002` | Already fixed prior to Round A (`docs/archive/admin-panel/API-002-admin-routes-select-columns-the-schema-lacks.md`, commits `e5f2edb`, `a71580d`, `7cda7f0`, `#57`). Re-verified against current code: zero `role, name`, `users(name)`, or `products(title)` selects remain under `artifacts/api-server/src`, and `orders.ts` uses `order_admin_notes`. | Already fixed (`#57`, `e5f2edb`) |
| `CNT-008` | Replaced `"PageTranslations: public read"` (`USING (true)`) with `"PageTranslations: public read published"` (joining `public.pages` on `id`, `store_id`, `published = true`) and `"PageTranslations: admin all"` in migration `20261206140000_page_translations_published_rls.sql`. Verified with pgTAP `page_translations_rls.test.sql`. | `5113c20` |
| `CAT-024` | Moved `requireAdmin` before `uploadProductImageMiddleware` on `POST /admin/products/:id/images/upload` (`product-images.ts`) and mapped `MulterError` (`LIMIT_FILE_SIZE` → `413`, others → `400`). | `0cc53bd` |
| `API-011` | Added `enforceQuota("products")` to `POST /admin/products/:id/duplicate` (`products.ts`), enforced `checkQuota("admin_users")` on `POST /admin/users` (`role === "admin"`) and `PATCH /admin/users/:id/role` (`newRole === "admin"`), threw `QuotaCountError` on DB count errors in `countLiveUsage` (`quota-io.ts`) instead of returning `0`, and failed closed (`503`) on `QuotaCountError` in `enforceQuota.ts` / `usage.ts`. | `0cc53bd` |
| `CNT-009` | Prevented admins from demoting/changing another admin's role (`403 cannot_demote_admin`) in `PATCH /admin/users/:id/role` (`users.ts`), added `cannot_demote_admin` to `user-error-key.ts` and `az.ts`/`en.ts`/`ru.ts`, and disabled the role selector for other admins in `UserRoleControl.tsx`. | `0cc53bd` |
| `API-006` | Verified `banners.ts`, `comments.ts`, `settings.ts`, and `receipt-lines.ts` already check DB errors and missing rows, and fixed the last discarded phone-normalization `.update()` error in `users.ts`. | `0cc53bd` |
| `API-010` | Added Zod validation for `GET /admin/orders/export` query (`orders.ts`), coupon non-empty `code` and `expires_at > starts_at` (`schemas.ts`, `coupons.ts`), strict allowlisted `store_settings` keys (`settings.ts`), boolean `approved` (`comments.ts`), Az phone check on `/admin/whatsapp/test` (`whatsapp.ts`), `UpdateProductStockSchema` + `max(200)` bulk IDs + `req.validatedBody` (`products.ts`, `banners.ts`), upper bounds on `receipt-lines.ts`, and `no-raw-req-body-destructure` invariant (`check-invariants.mjs`). | `6975df3` |
| `STK-015` | Updated `POST /admin/stocktakes/:id/resolve` (`stocktakes.ts`) to compute `resolved_quantity` server-side from `stocktake_lines.counted_quantity` (requiring `chosen_line_id` for `override`, summing lines for `sum`), and added `writeAudit` to `stocktakes.ts` (create, update, resolve, opening-costs), `stocktake-lines.ts`, and `receipt-lines.ts`. | `6975df3` |
| `CAT-012` | Added `SLUG_REGEX`, `parent_id !== self`, root-only parent, and no-children-on-reparent validation + `writeAudit` in `categories.ts`. Updated `CategoriesPage.tsx` + `az.ts`/`en.ts`/`ru.ts` delete dialog copy to state that subcategories move to the top level and include `{products}` count from `product_categories(count)`. | `6975df3`, `2ac6140` |
| `CAT-026` | Escaped `\`, `%`, `_` before `.ilike("name", ...)` in `brands-management.ts` (`escapeLikeExact`). Updated `BrandsPage.tsx` + `az.ts`/`en.ts`/`ru.ts` to show `nameRequired` for empty names, `saveFailed` in a modal `role="alert"` banner for network/unknown errors, and accessible label/error ARIA attributes. | `2ac6140` |
| `SHL-004` | Migrated `PagesPage.tsx` delete from `await adminFetch` to `await adminJson`, replaced `alert(...)` in `AgedReservationsList.tsx` with inline `role="alert"` + `toast` + `adminJson`, and added `!res.ok` error surfacing in `OrderDetailPage.tsx` `handleTestSend`. | `2ac6140` |
| `CNT-020` | Wired `error` and `refetch` from `useAdminList` into `<DataTable>` in `UsersPage.tsx`, and suppressed empty-state rendering when initial load fails in `BannersPage.tsx` and `CommentsPage.tsx` (with Retry buttons). | `2ac6140` |

## Tasks left open

None.

## Blocked / Assumptions / Not verified

- **Design decisions recorded without stopping for phase review** (implementing the smallest option specified in the Round A prompt/task files):
  - **`CNT-009`:** Chose forbidding changing another `admin`'s role via `PATCH /admin/users/:id/role` (`403 cannot_demote_admin`) rather than adding a new `is_owner` schema column.
  - **`API-011`:** Decided fail-closed (`503`) on local DB usage count errors (`QuotaCountError`) while keeping Control_Plane fetch failures fail-open for store availability (matching existing `enforce-quota.test.ts` contract).
  - **`CAT-012`:** Kept `ON DELETE SET NULL` on `categories.parent_id` and updated the UI confirmation dialog to state that subcategories move to the top level and show the unlinked product count.
- **`API-010` `:id` param UUID check:** Kept Postgres `22P02 → 400 invalid_input` mapping via `sendDbError` rather than adding a strict UUID regex middleware on `:id`/`:lineId` routes in `products.ts`, `categories.ts`, `stocktakes.ts`, `stocktake-lines.ts`, and `coupons.ts`, because existing unit tests (`cat-categories-api.test.ts`, `cat-products-write-api.test.ts`, `cat-products-delete-api.test.ts`, `stk-stocktake-audit-guards.test.ts`, `ord-coupons-patch.test.ts`) pass synthetic non-UUID IDs (`"p-1"`, `"st-1"`, `"c-1"`).
- **Testing tiers:** Ran offline Vitest (`pnpm test:unit`: `store-unit` + `env-validation`), `pnpm run typecheck`, `pnpm run audit:invariants`, and local database rebuild + pgTAP (`pnpm db:rebuild --skip-api`). Did NOT run `pnpm test:integration` (`api-integration`) or Playwright E2E locally (no Supabase/API env vars configured for `tests/setup.ts`); `api-integration` runs in CI.
- **Modern Web Guidance:** Queried `npx -y modern-web-guidance@latest search "inline form error alert"` and `retrieve "accessible-error-announcement"` before editing `BrandsPage.tsx`; applied `<label htmlFor>`, `aria-invalid`, `aria-describedby`, and `role="alert"`.

## Tests added, changed, deleted, or weakened

### Added (9 files, 29 tests; every file ≤ 200 lines)
- `artifacts/store/src/__tests__/cat-024-product-image-upload.test.ts` (3 tests): unauthenticated >5 MB upload returns `403` before buffering, admin >5 MB upload returns `413`, valid admin PNG succeeds (`201`).
- `artifacts/store/src/__tests__/api-011-quota-enforcement.test.ts` (4 tests): `POST /admin/products/:id/duplicate` blocked at `403`, `POST /admin/users` & `PATCH /admin/users/:id/role` enforce `admin_users` quota for `admin` while allowing `staff`, `countLiveUsage` throws `QuotaCountError` and `checkQuota` fails closed (`503`).
- `artifacts/store/src/__tests__/cnt-009-api-006-users-route.test.ts` (2 tests): `PATCH /admin/users/:id/role` returns `403 cannot_demote_admin` for other admins + `UserRoleControl` disabled + translations present; `POST /admin/users` returns `500` when phone normalization `.update()` fails.
- `artifacts/store/src/__tests__/api-010-validation.test.ts` (6 tests): `GET /admin/orders/export` bad dates return `400`; `POST /admin/coupons` rejects percentage > 100, empty code, and `expires_at <= starts_at`; `PATCH /admin/settings` rejects unknown keys and non-integer signals; `PATCH /admin/comments/:id` requires boolean; `POST /admin/whatsapp/test` validates Az phone; `bulk-flag` rejects >200 IDs.
- `artifacts/store/src/__tests__/stk-015-resolve-and-audit.test.ts` (2 tests): `POST /admin/stocktakes/:id/resolve` computes `resolved_quantity` server-side for `override` and `sum`; `writeAudit` emitted on stocktake create/update/resolve and stocktake-line / receipt-line mutations.
- `artifacts/store/src/__tests__/cat-012-categories-api.test.ts` (2 tests): category slug/self-parent/non-root-parent validation (`400`) and `writeAudit` on create/update/delete.
- `artifacts/store/src/__tests__/cnt-020-shl-004-error-states.test.ts` (4 tests): `UsersPage` loading + error state, `BannersPage` & `CommentsPage` error state without empty state, `PagesPage` delete via `adminJson`, `AgedReservationsList` inline `role="alert"` instead of `window.alert`.
- `artifacts/store/src/__tests__/cat-026-brands-error-and-wildcard.test.ts` (2 tests): `BrandsPage` `nameRequired` + `saveFailed` modal alert (not `invalidUrl`), `brands-management.ts` escapes `_` and `%` in `.ilike`.
- `artifacts/store/src/__tests__/cat-012-categories-ui.test.ts` (1 test): `CategoriesPage` delete dialog states subcategories move to top level and shows unlinked product count.
- `supabase/tests/page_translations_rls.test.sql` (pgTAP, 9 assertions): `anon` and `authenticated` customers see only published page translations; admins read and write both draft and published translations.

### Changed
- `artifacts/store/src/__tests__/admin-staff-management.test.ts`: added `expect(u.error.cannot_demote_admin).toBeDefined()` across `az`, `ru`, `en`.
- `artifacts/api-server/tests/admin-users.test.ts`: updated `"prevents demoting the last admin with 409 last_admin"` → `"prevents demoting another admin with 403 cannot_demote_admin (CNT-009)"` to match the new `CNT-009` rule forbidding demoting another admin via the API.
- `artifacts/store/src/__tests__/cnt-wave2b-medium.test.ts`: updated `PATCH /admin/settings` DB-error test fixture key from `{ k: "v" }` to `{ brand_banner_enabled: "true" }` so it tests DB `500` against the new `API-010` allowlisted schema.

### Deleted, renamed, or weakened
None.

## Migrations added

- `supabase/migrations/20261206140000_page_translations_published_rls.sql` (and updated `supabase/schema.snapshot.txt` via `pnpm db:rebuild --skip-api`).

## Verification command outputs

### `pnpm db:rebuild --skip-api`

```text
> workspace@0.0.0 db:rebuild C:\Users\user\Documents\ecommerce-latest
> node scripts/db/rebuild.mjs "--skip-api"

Control plane: starting...
Control plane: resetting database...
Control plane: reading catalog...
Control plane: verifying migration up...
Control plane: writing snapshot...
Control plane: stopping...
Store: starting...
Store: resetting database...
Store: reading catalog...
Store: verifying migration up...
Store: writing snapshot...
Store: running pgTAP tests...
Files=18, Tests=255,  1 wallclock secs ( 0.06 usr  0.02 sys +  0.12 cusr  0.04 csys =  0.24 CPU)
Store: running anon probe...
To stop the store stack: pnpm exec supabase stop
```

### `pnpm run typecheck`

```text
> workspace@0.0.0 typecheck C:\Users\user\Documents\ecommerce-latest
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\Documents\ecommerce-latest
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm test:unit`

```text
> workspace@0.0.0 test:unit C:\Users\user\Documents\ecommerce-latest
> vitest --run --project store-unit --project env-validation

 Test Files  141 passed (141)
      Tests  1084 passed (1084)
   Start at  21:21:27
   Duration  39.98s (transform 17.83s, setup 0ms, collect 113.06s, tests 61.45s, environment 245.72s, prepare 46.47s)
```

### `pnpm run audit:invariants`

```text
> workspace@0.0.0 audit:invariants C:\Users\user\Documents\ecommerce-latest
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
ok    no-raw-req-body-destructure      0 total, 0 new

All invariant checks passed.
```
