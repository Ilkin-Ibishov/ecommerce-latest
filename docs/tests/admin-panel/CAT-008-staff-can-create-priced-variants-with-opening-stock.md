# CAT-008: Staff can create variants with any price and post opening-balance stock

Status: fixed
Severity: high
Type: security
Area: Admin > Products > Variants (API)
Files: artifacts/api-server/src/routes/inventory.ts:225, artifacts/api-server/src/routes/inventory.ts:279, artifacts/api-server/src/routes/inventory.ts:303, artifacts/api-server/src/routes/inventory.ts:418, supabase/migrations/20261130061537_remote_schema.sql:3076, supabase/migrations/20261130061537_remote_schema.sql:3853

## Problem
Two staff restrictions exist: staff may not set prices (`PATCH /admin/variants/:id`, plus a DB trigger), and staff may not post `opening_balance` movements (F5, `POST /admin/stock/adjust`). `POST /admin/products/:id/variants` is open to staff and enforces neither. A staff user can create a sellable variant at any price and inject any quantity as an `opening_balance` movement. The DB price guard does not help, because it fires only on UPDATE and checks `auth.uid()`, which is null under the service-role client the API uses.

## Evidence
- `inventory.ts:225`: `router.post("/admin/products/:id/variants", requireStaffOrAdmin, ...)`. `:231-247` inserts `price` from the body with no role check.
- `inventory.ts:279-289`: `if (openingQty > 0) insert stock_movements { reason: "opening_balance", ... }`. There is no role check.
- Compare `inventory.ts:303-305` (PATCH refuses `price` for staff) and `:418-424` (`ADMIN_ONLY_REASONS = ["opening_balance", "stocktake_correction"]` returns 403 for staff).
- `remote_schema.sql:3853-3856`: the `product_variants_guard_price` trigger is `BEFORE UPDATE OF price`, not INSERT. `:3081`: the guard looks up `auth.uid()`, which the service-role client (`getAdminSupabase`) does not set.

## Impact
A staff account can add stock that never arrived (inventory value and shrinkage hidden) and create a cheap variant of an expensive product to sell at the till. Both bypass the owner-only rules that exist for exactly this.

## Fix
In `POST /admin/products/:id/variants`, when `userRole === "staff"`, reject a non-default `price` (or require the admin role for variant creation entirely), and reject `initial_quantity > 0` (or post it as a non-admin reason that F5 allows). Mirror the rules already in PATCH and `/admin/stock/adjust`. Add the same check to `is_default` changes in PATCH if staff must not re-point the default variant.

## Acceptance
- An API test: a staff token on POST `/admin/products/:id/variants` with `initial_quantity: 5` returns 403 and creates no `stock_movements` row.
- An API test: a staff token cannot create a variant with a price (403), while an admin token can.

## Resolution
- **What changed (Express API & UI):** Updated `POST /admin/products/:id/variants` in `artifacts/api-server/src/routes/inventory.ts` to require `userRole === "admin"` (`403` for staff), validate `price` and `initial_quantity`, check every secondary insert error, and clean up orphan variants on failure; updated `PATCH /admin/variants/:id` to also block `is_default` edits by staff (`403`), validate `price` for admins, check barcode/cost errors, and verify variant existence (`404` if missing) even when `updates` is empty (e.g. `{ cost_price: 10 }`); updated `ProductVariantManager.tsx` to resolve session role via `useAdminRole()` when `userRole` prop is omitted (failing closed until confirmed `"admin"`) and hide variant creation UI from staff.
- **What changed (DB layer):** Added `supabase/migrations/20261206120100_harden_variant_staff_rls.sql` dropping `"Variants: staff insert"` and `"Variants: staff update"` on `public.product_variants` so staff JWTs cannot insert or update variants directly via PostgREST (all staff variant mutations route through Express API `service_role` endpoints with role checks and audit logging).
- **Commits:** `e0b743f`, `766431d` (API & UI); `8ab260f` (DB RLS hardening & pgTAP)
- **Tests:** `artifacts/store/src/__tests__/cat-variant-auth.test.ts` (3 tests), `artifacts/store/src/__tests__/cat-variant-patch-auth.test.ts` (3 tests), `artifacts/store/src/__tests__/cat-variant-manager-ui.test.ts` (3 tests); `supabase/tests/variant_staff_rls.test.sql` (15 pgTAP assertions), `supabase/tests/on_hand_insert_guard.test.sql`, and `supabase/tests/on_hand_repair.test.sql` verified via `pnpm db:rebuild --skip-api`.
