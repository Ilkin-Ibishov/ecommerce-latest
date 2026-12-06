# CAT-020: SKU (and non-Azerbaijani titles) cannot be searched on Products or Inventory

Status: fixed
Severity: medium
Type: ux
Area: Admin > Products list, Inventory
Files: artifacts/store/src/pages/admin/ProductsPage.tsx:109, supabase/migrations/20261130061537_remote_schema.sql:1199, artifacts/store/src/pages/admin/InventoryPage.tsx:230

## Problem
Both lists show a SKU column, but neither search matches SKU. Products searches `products.search_text`, which the trigger builds from slug, brand and the `az` title only. Inventory's client-side search checks title (az), slug and brand. A search for a SKU, or for a product's Russian or English title, returns nothing. The Products search also passes the user's text into `ilike` without escaping `%` and `_`, so those characters act as wildcards.

## Evidence
- `ProductsPage.tsx:109`: `query.ilike("search_text", ...)` with the trimmed term wrapped in `%...%` and nothing escaped.
- `remote_schema.sql:1199-1201`: `SET search_text = v_slug || ' ' || COALESCE(v_brand, '') || ' ' || COALESCE(v_az_title, '')`. There is no `sku`.
- `InventoryPage.tsx:230-238`: `p.title...includes(q) || p.slug...includes(q) || p.brand...includes(q)`. `p.sku` is not checked, although it is loaded (`:179`) and displayed.

## Impact
The owner and staff, who naturally search by SKU or barcode-like codes from a shelf label, cannot find products. They have to scroll the list instead.

## Fix
Products: add `.or(...)` with `sku.ilike` alongside `search_text`, or include `sku` (and the ru/en titles) in `fn_update_search_text` through a migration that also backfills `search_text`. Escape `%`, `_` and `\` in the user term. Inventory: add `p.sku` to the client filter now, and to the server query once CAT-019 moves it server-side.

## Acceptance
- Searching an exact SKU on Products and on Inventory returns that product.
- Searching `50%` matches the literal text, not "50 followed by anything".

## Resolution
- Updated `GET /admin/products` in `artifacts/api-server/src/routes/admin/products.ts` to escape `%`, `_`, `\` via `escapeIlike` + `quotePostgrestValue` and match `search_text`, `products.sku`, `product_variants.sku`, and `product_translations.title` across all locales.
- Updated `artifacts/store/src/pages/admin/InventoryPage.tsx` to include `p.sku` and `p.allTitles` (all locales) in the search filter.
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`.
