# CAT-003: Products list stock column, stock filters and stock sort read `products.stock`, which the ledger never updates

Status: fixed
Severity: high
Type: business
Area: Admin > Products list
Files: artifacts/store/src/pages/admin/ProductsPage.tsx:92, artifacts/store/src/pages/admin/ProductsPage.tsx:99, artifacts/store/src/pages/admin/ProductsPage.tsx:115, artifacts/store/src/pages/admin/ProductsPage.tsx:349, artifacts/api-server/src/routes/admin/products.ts:62, supabase/migrations/20261130061537_remote_schema.sql:2969

## Problem
Stock lives in `product_variants.on_hand`, which the `trg_apply_stock_movement` trigger maintains. The products list instead selects, sorts and filters on the legacy `products.stock` column. Product create inserts that column as `0` and nothing ever updates it. So the list shows wrong stock for every product. The "low stock" and "out of stock" filters and the stock sort all work on a column that is always 0 for products created through the admin.

## Evidence
- `ProductsPage.tsx:92`: the select includes `stock`. `:99-100` orders by `stock`. `:115-116`: `low_stock` is `.gt("stock", 0).lt("stock", 10)` and `out_of_stock` is `.eq("stock", 0)`.
- `ProductsPage.tsx:347-351`: `<StockCell initialStock={p.stock} ...>`.
- `products.ts:62` inserts `stock: 0`. The opening quantity goes to `stock_movements`, which updates `product_variants.on_hand` (`remote_schema.sql:3008-3012`). `products.ts:151` notes that stock is never written on edit.
- The only `UPDATE public.products` statements in the migrations are the `search_text` and `search_vector` triggers (`remote_schema.sql:1199`, `:3183`). Nothing syncs `products.stock`.
- The `low_stock` filter also hard-codes `< 10` and ignores the per-variant `low_stock_threshold` that the inventory signals use.

## Impact
The owner sees 0 (red) for products that are in stock, filters "out of stock" and gets in-stock items, and cannot find items that are really low. After a quick stock edit, the cell shows the new number only until the page reloads.

## Fix
Drive the list from variant data. Either select the aggregate from `product_variant_availability` (already served by `GET /admin/inventory/availability`), or embed `product_variants(on_hand)` and sum it. Filter and sort server-side through an API endpoint that reads the variant tables. Use `low_stock_threshold` for "low stock" instead of `< 10`. Stop reading `products.stock` in the admin.

## Acceptance
- A product created with opening quantity 7 shows 7 in the list after a reload.
- The "out of stock" filter returns only products whose variants have `on_hand` 0 in total. "Low stock" matches the inventory low-stock signal.
- Sorting by stock orders by the real on-hand quantity.

## Resolution
- **What changed:** Added `GET /admin/products` in `artifacts/api-server/src/routes/admin/products.ts` that embeds `product_variants(id, on_hand, is_default)`, computes `on_hand` and `variant_count` without reading `products.stock`, filters `low_stock` via `get_low_stock_signals` RPC and `out_of_stock` via summed `on_hand <= 0`, and sorts by real `on_hand`; updated `ProductsPage.tsx` to fetch `/admin/products` via `adminFetch` and pass `p.on_hand` and `p.variant_count` to `<StockCell>`.
- **Commits:** `144d66f`, `11eae11`, `766431d`
- **Tests:** `artifacts/store/src/__tests__/cat-products-list-api.test.ts` (`CAT-003 API`, 3 tests) and `artifacts/store/src/__tests__/cat-products-page.test.ts` (`displays variant on_hand (not legacy stock) and guards multi-variant StockCell`)
