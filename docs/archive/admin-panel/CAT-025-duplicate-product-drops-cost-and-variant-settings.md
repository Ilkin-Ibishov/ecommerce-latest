# CAT-025: "Duplicate product" drops cost, unit, stock settings and extra variants, and fails on the second copy

Status: fixed
Severity: medium
Type: business
Area: Admin > Products list > Duplicate
Files: artifacts/api-server/src/routes/admin/products.ts:265, artifacts/api-server/src/routes/admin/products.ts:277, artifacts/api-server/src/routes/admin/products.ts:284, artifacts/api-server/src/routes/admin/products.ts:295, artifacts/store/src/pages/admin/ProductsPage.tsx:216

## Problem
The duplicate route creates a default variant with hard-coded `unit_of_measure: "pcs"` and `cost_price: 0`. It does not copy `track_stock`, `low_stock_threshold`, barcodes or any non-default variants. The copy's SKU is always `${sku}-COPY`, so duplicating the same product twice violates `products_sku_key` and fails. The UI then does nothing, silently. Titles get an English " (copy)" suffix in every language.

## Evidence
- `products.ts:277`: `sku` is the source SKU with `-COPY` appended (template literal), else null. `remote_schema.sql:547`: `CONSTRAINT "products_sku_key" UNIQUE (sku)`.
- `products.ts:284-292`: variant insert with `unit_of_measure: "pcs"`, no `track_stock` or `low_stock_threshold`, and only the default variant.
- `products.ts:295-298`: `variant_costs` insert with `cost_price: 0`.
- `products.ts:301`: each translation title gets the literal suffix ` (copy)` for az, ru and en.
- `ProductsPage.tsx:216-219`: `if (data.id) navigate(...)`. On error nothing is shown.

## Impact
A duplicated product that is sold carries a cost of 0, so margin reports show 100% margin. A product sold by kg or litre is silently converted to pieces, and unit of measure is immutable afterwards (`trg_guard_variant_uom_immutable`). Duplicating twice appears broken.

## Fix
Copy the source default variant's `unit_of_measure`, `track_stock`, `low_stock_threshold` and `variant_costs.cost_price`. Copy non-default variants (without their barcodes, so the copy does not share scan codes with the original). Generate a unique SKU (for example append a counter or timestamp, as the slug already does at `:275`), or leave SKU null for the owner to fill in. Check every insert's error (CAT-007), and show errors in the UI (CAT-011).

## Acceptance
- Duplicating a kg-priced product with cost 3.50 yields a copy with unit kg and cost 3.50.
- Duplicating the same product twice succeeds both times.

## Resolution
Closed 2026-12-06 in Round C. Implemented atomic `admin_duplicate_product` (`20261206150600_atomic_duplicate_product.sql`) wired into `POST /admin/products/:id/duplicate` to copy all variants (preserving `unit_of_measure`, `track_stock`, `low_stock_threshold`, and `variant_costs.cost_price`, omitting `barcode`), option types/values, images, categories, specs, localized copy suffixes (`(nüsxə)`/`(копия)`/`(copy)`), and unique slug/SKU suffixes across repeated copies. Verified in `supabase/tests/atomic_catalog_writes.test.sql` and `artifacts/store/src/__tests__/api-007-cat-025-catalog-rpcs.test.ts`.
