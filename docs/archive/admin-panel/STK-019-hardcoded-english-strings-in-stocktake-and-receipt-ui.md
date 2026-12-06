# STK-019: Stocktake counting, variance review and several receipt/supplier/margin strings are hardcoded English

Status: fixed
Severity: medium
Type: i18n
Area: Stocktakes, receipts, suppliers, margin report
Files: artifacts/store/src/pages/admin/StocktakeCountPage.tsx:151, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:54, artifacts/store/src/components/admin/NewStocktakeModal.tsx:72, artifacts/store/src/components/admin/StocktakeRecentLines.tsx:11, artifacts/store/src/components/admin/StocktakeTypoModal.tsx:15, artifacts/store/src/components/admin/StocktakeResolutionCard.tsx:25, artifacts/store/src/pages/admin/StocktakesPage.tsx:86, artifacts/store/src/pages/admin/ReceiptsPage.tsx:132, artifacts/store/src/components/admin/ReceiptLinesTable.tsx:59, artifacts/store/src/components/admin/ReceiptScannerBar.tsx:34, artifacts/store/src/components/admin/NewReceiptModal.tsx:44, artifacts/store/src/components/admin/MarginContributorsTable.tsx:28, artifacts/store/src/pages/admin/MarginReportPage.tsx:32, artifacts/api-server/src/routes/admin/margins.ts:68, artifacts/api-server/src/routes/admin/receipts.ts:178

## Problem
Six stocktake files do not call `t()` at all, although an `Admin.Stocktakes` namespace with keys for most of these labels
already exists (`scannerTitle`, `fixTypo`, `recount`, `shrinkage`, `unvaluedShrinkage`, `coverage`, `conflicts`,
`postStocktake`, …) and is unused. Receipt, supplier and margin screens mix translated labels with English literals, the
margin category filter shows the category **slug**, and the count page writes English shelf names into the database as
`location_note`.

## Evidence
- `StocktakeCountPage.tsx` imports no `useI18n`; literals include "Loading counter…" (151), "{n} scans" (163), "Location:" (169), presets `["Shelf A", "Shelf B", "Store Room", "Front"]` (172, default `useState("Shelf A")` line 31 — saved as `location_note`), "Scan barcode or type SKU…" (195), "Find" (202), "Save Count" (225), "Your Recent Counts" (232), error texts (70, 73, 90, 111, 129, 135).
- `StocktakeVariancePage.tsx` imports no `useI18n`; literals include the post confirmation (54), "Loading variance review…" (67), "Post Stocktake" (101), KPI labels (113-148), table headers (176-181), "No SKU" (190), "Unvalued (0 ₼)" (206).
- `NewStocktakeModal.tsx`: "Please enter a stocktake title" (27), "Stocktake Title *" (72), "Establish Initial Opening Count (Go-Live)" (95), "Notes (Optional)" (107), "Cancel" (124), "Creating…"/"Start Counting" (131).
- `StocktakeRecentLines.tsx` (11, 31, 39), `StocktakeTypoModal.tsx` (15, 17, 32, 39), `StocktakeResolutionCard.tsx` (25, 29, 49, 60).
- `StocktakesPage.tsx`: "Loading stocktakes…" (86), "Start your first count…" (91), "Title" (99), "lines" (135).
- Receipts: "View" (ReceiptsPage.tsx:132); "Product Variant", "pcs", "Delete line" (ReceiptLinesTable.tsx:59, 61, 87); barcode errors (ReceiptScannerBar.tsx:34, 41); "Please select a supplier", "Failed to create receipt", "(AZN)", "Shipping / Çatdırılma", "Customs / Gömrük" (NewReceiptModal.tsx:44, 73, 116, 118, 120); product title fixed to the `az` translation server-side (receipts.ts:178).
- Suppliers: `title="Edit"`, `title="Delete"` (SuppliersPage.tsx:137, 144); "Failed to save supplier" (SupplierModal.tsx:78).
- Margins: "{n} items" (MarginContributorsTable.tsx:28); category options use `c.slug` as the name (MarginReportPage.tsx:31-32); "Uncategorized" (margins.ts:68).
- Rule: "No hardcoded UI strings. Every visible string uses t("key")" (artifacts/store/AGENTS.md).

## Impact
Azerbaijani- and Russian-speaking counters and owners get an English-only counting and variance workflow; shelf names are
stored in English; the category filter shows URL slugs.

## Fix
Wire `useI18n()` into the six stocktake files and use the existing `Admin.Stocktakes` keys, adding missing ones to
`az.ts`, `ru.ts`, `en.ts` together (skill `locale-key-add`). Make location presets translatable labels but store a
neutral value (or let the counter type the location). Replace the receipt/supplier/margin literals with keys; show
translated category names via `category_translations` and `getTranslatedField`.

## Acceptance
- Switching the admin to `az` or `ru` leaves no English text on the stocktake list, count, variance and receipt pages.
- `i18n-consistency` test passes with the new keys.
- The margin category filter shows translated category names.

## Resolution
Stocktake count/variance/list pages, recent lines, typo modal, resolution card, new-stocktake modal, receipts, scanner bar, supplier modal and margin report use `Admin.Stocktakes/Receipts/Suppliers/Margins` keys. Location presets are stored as codes (`shelf_a`, `shelf_b`, `store_room`, `front`) and shown via `Admin.Stocktakes.loc_*`; legacy free text displays as is. Margin category filter uses `category_translations` with the admin locale.

Commit `7dd400e`. Test: `i18n-round-e-admin-strings.test.ts` (offline Vitest).

## Not fixed
API-side literals are out of scope for this UI task: the az title lookup in `artifacts/api-server/src/routes/admin/receipts.ts` and the "Uncategorized" string in `margins.ts`.
