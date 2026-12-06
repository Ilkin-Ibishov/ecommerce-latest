# CAT-014: Variant manager can only create variants; they cannot be edited, deleted or given options

Status: fixed
Severity: medium
Type: defect
Area: Admin > Products > Edit product > Variants
Files: artifacts/store/src/components/admin/ProductVariantManager.tsx:55, artifacts/store/src/components/admin/ProductVariantManager.tsx:147, artifacts/store/src/pages/admin/ProductFormPage.tsx:255, artifacts/api-server/src/routes/inventory.ts:296, artifacts/api-server/src/routes/inventory.ts:266

## Problem
`ProductVariantManager` lists variants and has an "Add Variant" form, but no edit or delete control. The API already supports `PATCH /admin/variants/:id` (price, SKU, barcode, cost, track_stock, low_stock_threshold, sort_order, is_default), but no admin UI calls it. A non-default variant's price, SKU, barcode or cost therefore cannot be corrected after creation. The product form only syncs the default variant (`products.ts:168-174`). The add form also sends no `option_value_ids` (the API accepts them at `inventory.ts:266-270`), so variants have no size or colour and are told apart only by SKU. The component is mounted without `userRole`, so it always assumes `"admin"`.

## Evidence
- `ProductVariantManager.tsx:147-176`: each variant row shows a label, price, on-hand and an "Audit" button. There is no edit or delete.
- `ProductVariantManager.tsx:60-69`: the POST body has `sku, barcode, price, initial_quantity, unit_of_measure, cost_price` and no `option_value_ids`, `track_stock` or `low_stock_threshold`.
- `grep -rn "admin/variants/" artifacts/store/src` finds only the movements call (`VariantMovementHistoryModal.tsx:49`). Nothing PATCHes a variant.
- `ProductFormPage.tsx:255`: `<ProductVariantManager productId={productId} />`. With `userRole` defaulting to `"admin"` (`ProductVariantManager.tsx:20`), the staff branch at `:181-186` never renders.

## Impact
A typo in a variant's price or barcode is permanent from the owner's point of view, short of database access. A mistyped price is sold at the till. Multi-variant products cannot be presented as sizes or colours.

## Fix
Add an inline edit form per variant row that calls `PATCH /admin/variants/:id` with the same fields as create (price, sku, barcode, cost_price, track_stock, low_stock_threshold). Show server errors. Pass the real role from `useAdminRole()` into `ProductVariantManager`. Option types and values need a spec, because no admin UI or route for `product_option_types` exists in this area; raise it with the architect.

## Acceptance
- The owner can change a non-default variant's price and barcode from the edit page, and the change persists.
- A failed variant edit shows the server error.

## Resolution
Closed 2026-12-06 in Round C. Updated `ProductVariantManager.tsx` with inline per-row edit forms (`PATCH /admin/variants/:id` for SKU, barcode, price, cost price, track stock, and low-stock threshold), error surfacing without losing form input, `track_stock`/`low_stock_threshold` controls on Add Variant, and real `userRole` passed from `ProductFormPage.tsx` via `useAdminRole()`. Fixed `PATCH /admin/variants/:id` in `inventory.ts` to demote prior primary barcodes on change and remove primary barcodes when cleared. Verified in `artifacts/store/src/__tests__/cat-014-023-027-ui.test.ts` and `cat-variant-patch-auth.test.ts`. Note: `product_option_types` / `product_option_values` UI and API remain deferred for an architectural spec per `docs/tests/admin-panel/notes/C-fix-notes.md`.
