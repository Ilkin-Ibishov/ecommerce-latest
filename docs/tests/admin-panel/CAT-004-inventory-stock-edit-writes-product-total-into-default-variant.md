# CAT-004: Inventory quick stock edit writes the product-wide total into the default variant

Status: open
Severity: high
Type: business
Area: Admin > Inventory (StockCell)
Files: artifacts/store/src/pages/admin/InventoryPage.tsx:155, artifacts/store/src/pages/admin/InventoryPage.tsx:576, artifacts/store/src/components/admin/StockCell.tsx:40, artifacts/api-server/src/routes/admin/products.ts:226, supabase/migrations/20261130061537_remote_schema.sql:2912

## Problem
The inventory page shows one row per product, with `on_hand` summed over all of its variants. The stock cell on that row sends that summed number as the target to `PATCH /admin/products/:id/stock`, which calls `set_variant_stock_safe` with the product id. The function falls back to the default variant and sets that variant alone to the target. For any product with more than one variant, an edit moves the whole product total onto the default variant.

## Evidence
- `InventoryPage.tsx:155-167`: `cur.on_hand += Number(row.on_hand ?? 0)` sums the variant rows per `product_id`.
- `InventoryPage.tsx:576-578`: `<StockCell productId={p.id} initialStock={p.on_hand} ...>`.
- `StockCell.tsx:40-43`: `PATCH /admin/products/${productId}/stock` with `{ stock: newStock, reason }`.
- `remote_schema.sql:2940-2945`: when no variant has that id, the function selects `WHERE product_id = p_variant_id AND is_default = true` and posts `v_delta := p_target_stock - v_current_on_hand` against that variant only.
- Example: variants default 0, red 5, blue 5. The row shows 10. The owner types 12 after receiving 2. The default variant is set to 12, so the product total becomes 22. Ten phantom units are recorded as a `manual_adjustment` or `stocktake_correction` movement.
- `InventoryPage.tsx:579-586`: `onSaved` then writes the default variant's returned `on_hand` into the product row, so the display is also wrong.

## Impact
Stock and stock value are corrupted for every multi-variant product. Overselling or phantom stock follows, and the ledger gets incorrect adjustment rows that cannot be deleted because `stock_movements` is append-only.

## Fix
Do not offer an absolute product-level stock edit on aggregated rows. Either expand multi-variant products into variant rows and call `set_variant_stock_safe` with a variant id, or disable the cell when the product has more than one variant and link to the variant manager. Have `PATCH /admin/products/:id/stock` refuse products with more than one variant instead of silently picking the default one.

## Acceptance
- On a product with more than one variant, the inventory row offers no product-level absolute stock edit, or the edit targets an explicit variant.
- An API test: `PATCH /admin/products/:id/stock` on a multi-variant product returns 4xx and posts no movement.
- On a single-variant product the edit still works, and the row shows the new on-hand after a reload.
