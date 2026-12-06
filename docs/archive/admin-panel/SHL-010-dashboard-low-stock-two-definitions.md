# SHL-010: Dashboard low-stock card and low-stock list use different sources and thresholds

Status: fixed
Severity: medium
Type: business
Area: Dashboard stock signals
Files: artifacts/store/src/pages/admin/DashboardPage.tsx:39, artifacts/store/src/pages/admin/DashboardPage.tsx:134-137, artifacts/store/src/pages/admin/DashboardPage.tsx:374-381, artifacts/store/src/pages/admin/DashboardPage.tsx:408-436, artifacts/api-server/src/routes/admin/inventory-signals.ts:168-210, supabase/migrations/20261130061537_remote_schema.sql:1398-1403

## Problem
The same screen shows two "low stock" numbers. The card shows `signals.low_stock_count` from
`get_low_stock_signals` (variant on-hand vs the `low_stock_threshold` store setting, default 10).
The alert list below it reads `products.stock < 10` with a hardcoded constant, limited to 10 rows,
titled with the Azerbaijani translation only.

## Evidence
- `DashboardPage.tsx:39` — `const LOW_STOCK_THRESHOLD = 10;`
- `:134-137` — `from("products").select("id, stock, …").lt("stock", LOW_STOCK_THRESHOLD)…limit(10)`.
- `:377` — card value `signals ? signals.low_stock_count : lowStockProducts.length`.
- `:413` — list header "`{count}` product(s) running low" uses `lowStockProducts.length` (max 10).
- `remote_schema.sql:1401-1403` — the RPC reads `store_settings.key = 'low_stock_threshold'`.
- `:415` — the list's "Manage" link goes to `/admin/products` unfiltered, not to the matching inventory filter.

## Impact
When the owner changes the low-stock threshold in settings, the card follows it and the list does
not; the two numbers disagree (and the list caps at 10 while claiming a count). Wrong reorder decisions.

## Fix
Drop the second definition: render the list from `/admin/inventory/signals/low-stock` (already
used by Inventory) and link "Manage" to `/admin/inventory?filter=low_stock`. Remove
`LOW_STOCK_THRESHOLD`.

## Acceptance
- With `low_stock_threshold = 3`, the card count and the list contain the same variants.
- No `LOW_STOCK_THRESHOLD` constant in `DashboardPage.tsx`.

## Resolution
Closed 2026-12-06 in Round C. Updated `DashboardPage.tsx` so the Low Stock Alert banner reads variant signals directly from `/admin/inventory/signals/low-stock` (matching `/admin/inventory/signals/summary`'s `low_stock_count`), drops the hardcoded `p.stock < 5` color check, links rows to `/admin/products/:id/edit`, and links Manage to `/admin/inventory?filter=low_stock`. Verified in `artifacts/store/src/__tests__/shl-010-016-ui.test.ts`.
