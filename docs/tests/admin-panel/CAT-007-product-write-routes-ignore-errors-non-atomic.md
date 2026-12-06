# CAT-007: Product create, update and duplicate ignore errors on every secondary write and are not atomic

Status: fixed
Severity: high
Type: defect
Area: Admin > Products (API)
Files: artifacts/api-server/src/routes/admin/products.ts:72, artifacts/api-server/src/routes/admin/products.ts:152, artifacts/api-server/src/routes/admin/products.ts:201, artifacts/api-server/src/routes/admin/products.ts:214, artifacts/api-server/src/routes/admin/products.ts:284, artifacts/api-server/src/routes/admin/products.ts:129

## Problem
The product write routes issue 5-12 separate Supabase statements and check the `error` of only the first insert (create and duplicate) or of none (update, bulk flag). Update deletes translations, images, categories and specs and then re-inserts them. If an insert fails, the data is gone and the route still returns `{ success: true }`. Update also returns success for a product id that does not exist.

## Evidence
- Create: `products.ts:72-82` inserts the default variant and never reads `error`. If it fails, `if (variant)` skips cost and opening stock, leaving a product with no default variant (every stock operation then fails with ST002). Translations, images, categories and specs at `:103-114` are unchecked.
- Update: `:152-158` product update is unchecked. `:201-211` runs four `delete()` followed by `insert()` with no error checks. For example, an invalid `category_ids` element (any `z.string()` is accepted, `schemas.ts:56`) fails the insert after the delete has already removed all category links. `:214` always returns `{ success: true }`.
- Duplicate: `:284-311` checks none of the variant, cost, translation, image, category or spec inserts.
- Bulk flag: `:129` is unchecked and returns `count: ids.length` regardless.

## Impact
Products end up half-created or stripped of titles, images or categories with no error shown, and the audit log records success. Data integrity suffers and the owner cannot tell anything went wrong.

## Fix
Check `error` after every statement and return 4xx/5xx on the first failure. Return 404 when the update matched no row (`.select("id")` and check the length). The proper fix for atomicity is a single SQL function (`SECURITY DEFINER`, one transaction) that writes the product, default variant, cost, translations, categories and specs together. That needs a migration and a design note. Until then, at minimum stop returning success on failure.

## Acceptance
- An API test: PATCH with an invalid category id returns 4xx, and the product's existing category links are unchanged.
- An API test: PATCH for a non-existent id returns 404.
- An API test: create returns a non-2xx status if the default variant insert fails, and leaves no orphan `products` row.

## Resolution
- **What changed:** Updated `artifacts/api-server/src/routes/admin/products.ts`, `schemas.ts`, `categories.ts`, `bundles.ts`, and `product-images.ts` to check Supabase `{ error }` on every write (including `product_images` delete sort_order re-indexing), return `404` when an update/delete/bulk-flag matches 0 rows (skipping audit), restrict `lang_code` to `az|ru|en` and reject duplicate `lang_code`s, duplicate image `url`s, duplicate bundle `variant_id`s, and unknown FK references before deleting child rows, treat missing `product_specs` (`42P01`/`PGRST205`) as `[]` in duplicate, insert opening-balance `stock_movements` last, clean up orphan rows on mid-create failure, and remove `as unknown as` double-casts in `products.ts`. Note: full single-transaction SQL RPC atomicity remains tracked separately under `API-007` (requires migrations out of scope for Wave 1).
- **Commits:** `0ce8e59`, `99a767d`, `3efe5d2`, `766431d`
- **Tests:** `artifacts/store/src/__tests__/cat-products-write-api.test.ts` (5 tests), `artifacts/store/src/__tests__/cat-products-create-dup-api.test.ts` (3 tests), `artifacts/store/src/__tests__/cat-categories-api.test.ts` (4 tests), `artifacts/store/src/__tests__/cat-bundles-api.test.ts` (3 tests), `artifacts/store/src/__tests__/cat-image-delete-api.test.ts` (1 test), and `artifacts/store/src/__tests__/cat-products-page.test.ts` (bulk-flag 404 test)
