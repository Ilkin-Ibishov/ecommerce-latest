# CAT-023: Inventory stock buckets use contradictory thresholds, and the CSV exports category UUIDs

Status: open
Severity: medium
Type: business
Area: Admin > Inventory
Files: artifacts/store/src/pages/admin/InventoryPage.tsx:212, artifacts/store/src/pages/admin/InventoryPage.tsx:226, artifacts/store/src/pages/admin/InventoryPage.tsx:294, artifacts/store/src/pages/admin/InventoryPage.tsx:385, artifacts/store/src/pages/admin/InventoryPage.tsx:551

## Problem
"Low stock" comes from the per-variant `low_stock_threshold` signal, but "Healthy" is a hard-coded `available >= 10`, and the low-stock card's subtitle says "Less than 10 units". A product with 1-9 available and no low-stock signal appears in no bucket. A product with a threshold above 10 can be both "low" and "healthy". The row tint uses yet another cut-off (`< 5`). The CSV's category column writes raw category UUIDs.

## Evidence
- `InventoryPage.tsx:213` and `:222-224`: low is `lowStockProductIds.has(p.id)`, from `/admin/inventory/signals/low-stock`.
- `InventoryPage.tsx:214` and `:226`: healthy is `p.available_quantity === null || p.available_quantity >= 10`.
- `InventoryPage.tsx:385`: low-stock card `sub={t("Admin.Inventory.lessThanTen")}` ("Less than 10 units", `en.ts:940`).
- `InventoryPage.tsx:551-552`: row tint `p.available_quantity < 5`.
- `InventoryPage.tsx:294`: `row.categoryIds.join("; ")`, where `categoryIds` are `product_categories.category_id` values (`:189`).

## Impact
The summary cards do not add up, and the owner cannot trust "Healthy" or "Low" to decide what to reorder. The exported spreadsheet is unusable for category analysis.

## Fix
Define the buckets once, from the same source: out = available 0; low = has a low-stock signal; healthy = everything else tracked. Drop the hard-coded 10 and 5, and change the card subtitles to match. In the CSV, map category ids to titles (CategoryFilter already loads `categories` with translations) before joining.

## Acceptance
- Out + low + healthy + untracked equals the total product count.
- The CSV category column contains category names.
