# API-007: Product, category, bundle and brand writes run as separate statements

Status: fixed
Severity: medium
Type: defect
Area: Admin API — catalog editing
Files: artifacts/api-server/src/routes/admin/products.ts:60-116, artifacts/api-server/src/routes/admin/products.ts:152-211, artifacts/api-server/src/routes/admin/products.ts:269-313, artifacts/api-server/src/routes/admin/categories.ts:21-23, artifacts/api-server/src/routes/admin/bundles.ts:14-20, artifacts/api-server/src/routes/admin/brands-management.ts:121-131

## Problem
Saving one product runs up to twelve independent PostgREST calls. Children are replaced by
delete-then-insert. With no transaction, any failure or crash in the middle leaves a half-written
product. The handler does not notice (see API-006), so nothing reports it.

## Evidence
- Create (products.ts:60-116): insert `products`. Then the default `product_variants` row (`:72-82`): if this fails,
  `variant` is null and the product exists with no variant, so it can never be sold or counted. Then
  `variant_costs`, the opening `stock_movements` row, translations, images, categories, specs.
- Update (products.ts:152-211): update `products`, then for each child table `delete().eq("product_id", id)` followed
  by `insert(...)` (`:201-211`). If an insert fails after its delete, the product loses all its translations
  (title), images or category links.
- Duplicate (products.ts:269-313): the same chain.
- Categories update (categories.ts:21-23): deletes all `category_translations`, then re-inserts.
- Bundles (bundles.ts:14-20) `replaceLines`: delete then insert, noted as accepted debt in its own `ponytail:` comment.
- Brand reorder (brands-management.ts:121-131): one UPDATE per brand in a loop. A failure part-way leaves a mixed order.
- `products.stock` is written as 0 (products.ts:62) while the opening balance goes into `stock_movements`. Only the
  variant is kept in sync by the trigger.
- Overlaps with: CAT-007.

## Impact
The storefront can show a product with no title, image or category, or one that has no default variant and
fails at checkout. The owner sees "saved" and does not find out until a customer or a stocktake hits it.

## Fix
Move each multi-table save into one `SECURITY DEFINER` RPC that takes the validated payload as `jsonb`
(`admin_save_product(p_id, p_payload)`, `admin_save_category(...)`, `replace_bundle_lines(...)`,
`reorder_brands(p_ids uuid[])`). The route keeps the Zod validation and calls one RPC. Child tables are
replaced inside the function's single transaction.

## Acceptance
- A product update whose image insert fails leaves the previous translations, images, categories and specs intact (api-integration or pgTAP test).
- Product create either creates the product with its default variant and cost row, or creates nothing.
- Brand reorder is all-or-nothing.

## Resolution
Closed 2026-12-06 in Round C. Replaced multi-statement catalog mutations in `products.ts` (`POST /admin/products`, `PATCH /admin/products/:id`, `POST /admin/products/:id/duplicate`), `categories.ts` (`POST /admin/categories`, `PATCH /admin/categories/:id`), `bundles.ts` (`POST /admin/bundles`, `PUT /admin/bundles/:id`), and `brands-management.ts` (`PATCH /admin/brands/reorder`) with `SECURITY DEFINER`, `service_role`-only Postgres RPCs (`admin_save_product`, `admin_duplicate_product`, `admin_save_category`, `admin_save_bundle`, `admin_reorder_brands` in `20261206150400`, `20261206150500`, `20261206150600`). Verified rollback atomicity via `supabase/tests/atomic_catalog_writes.test.sql` and route unit tests in `cat-categories-api.test.ts`, `cat-products-create-dup-api.test.ts`, `cat-products-write-api.test.ts`, and `api-007-cat-025-catalog-rpcs.test.ts`.
