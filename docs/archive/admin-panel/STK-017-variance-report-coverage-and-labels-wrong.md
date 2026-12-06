# STK-017: Variance report counts non-countable variants as "uncounted", and shows untranslated titles and UTC times

Status: fixed
Severity: low
Type: business
Area: Stocktake variance (lib/stocktake-variance.ts, StocktakeVariancePage)
Files: artifacts/api-server/src/lib/stocktake-variance.ts:180, artifacts/api-server/src/lib/stocktake-variance.ts:97, artifacts/api-server/src/routes/admin/stocktake-lines.ts:53, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:137, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:193

## Problem
"Uncounted SKUs" is the number of all `product_variants` minus counted ones, but variants with `track_stock = false` can
never be counted (the line route rejects them), so coverage is always understated. Product titles come from the base
`products.title` (falling back to the English "Unknown Product") instead of the translated title used elsewhere, and the
"trade during count" window is printed as the UTC clock time sliced from an ISO string.

## Evidence
- `.from("product_variants").select("id", { count: "exact", head: true })` with no `track_stock` filter, then `uncountedVariants = totalStoreVariants - items.length` (stocktake-variance.ts:180-185).
- Non-tracked variants are refused on count: `if (variant.track_stock === false) return 400 "Cannot count non-tracked variant on a stocktake"` (stocktake-lines.ts:53-55).
- `const productTitle = vInfo?.products?.title ?? "Unknown Product";` (stocktake-variance.ts:97); other reports pick the `az` translation (`get_margin_report`, remote_schema.sql: `product_translations ... ORDER BY (pt.lang_code = 'az') DESC`).
- `{it.interleaved_window?.start?.slice(11, 16)}–{it.interleaved_window?.end?.slice(11, 16)}` (StocktakeVariancePage.tsx:193) — UTC HH:MM.
- Coverage card: `{summary.uncounted_variants_count} uncounted SKUs` (StocktakeVariancePage.tsx:137).

## Impact
The owner sees a full count reported as incomplete, cannot match product names to the shelf in the shop's language, and
reads sale times that are four hours off.

## Fix
Count only `track_stock = true` variants in the coverage query. Select `products(title, product_translations(lang_code,
title))` and use `getTranslatedField` on the client (or the locale-aware title server-side). Format the window with
`toLocaleTimeString()`.

## Acceptance
- A stocktake that counts every tracked variant shows 0 uncounted.
- Product titles appear in the admin's locale.
- The interleaved window shows local time.

## Resolution
Closed 2026-12-06 in Round C. Filtered the `product_variants` count query in `stocktake-variance.ts` to `.eq("track_stock", true)`, included `product_translations` in variance items, and updated `StocktakeVariancePage.tsx` to resolve titles via `getTranslatedField` in the active locale and display local time (`toLocaleTimeString`) for interleaved movements. Verified in `artifacts/store/src/__tests__/stk-012-017-018-022.test.ts`.
