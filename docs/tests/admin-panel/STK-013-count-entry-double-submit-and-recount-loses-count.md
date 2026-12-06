# STK-013: Stocktake counting can record the same count twice, and "Recount" deletes the existing count before a new one exists

Status: fixed
Severity: medium
Type: bug
Area: Stocktake counting (StocktakeCountPage)
Files: artifacts/store/src/pages/admin/StocktakeCountPage.tsx:86, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:134, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:137, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:224, supabase/migrations/20261130061537_remote_schema.sql:2195

## Problem
"Save Count" has no in-flight state: the button stays enabled while the POST runs, so a double tap on a phone (the page is
built for phones) inserts two lines for the same variant and location. Two lines with the same location are a "conflict"
that blocks posting until the owner resolves it. "Recount" deletes the existing line first and only then opens the counter;
if the counter is interrupted, navigates away or the next save fails, the variant silently drops out of the count.

## Evidence
- `handleSaveCount` posts without any `saving` flag (StocktakeCountPage.tsx:86-113); the button `onClick={handleSaveCount}` has no `disabled` (line 224).
- Duplicate same-location scans are unresolved conflicts in posting: `COUNT(DISTINCT NULLIF(TRIM(location_note), '')) AS distinct_locations ... WHERE sr.variant_id IS NULL AND (... OR vs.total_scans <> vs.distinct_locations)` (remote_schema.sql:2183-2201, raising ST009).
- Recount: `await adminJson(..., { method: "DELETE" }); setLines(prev => prev.filter(...)); setActiveVariant(...)` (StocktakeCountPage.tsx:134-149) — the old count is gone before any new one is saved.
- Scan form: `setBarcodeInput("")` in `finally` (line 76) clears the code even when it was not found, so the counter must retype it.

## Impact
Counters create phantom conflicts the owner must clean up, and a recount that is not finished loses that product's count;
a variant with no line is simply not corrected when the stocktake posts.

## Fix
Add a `saving` state to `handleSaveCount`, disable the save button while it is set. For recount, keep the old line until
the new count is saved: open the counter pre-filled, and on save `POST` the new line then `DELETE` the old one (or use the
typo-fix `PATCH` when the snapshot need not be refreshed). Keep the barcode in the input when it is not found.

## Acceptance
- Tapping "Save Count" twice quickly creates one line.
- Starting a recount and leaving the page leaves the original line in place.
- An unknown barcode stays in the input with the error shown.

## Resolution
- Added `saving` state and `savingRef` in-flight guard to `handleSaveCount` in `artifacts/store/src/pages/admin/StocktakeCountPage.tsx` with the Save Count button disabled while saving.
- Updated `handleRecount` to retain the existing count line until the replacement `POST` succeeds before issuing `DELETE` on the old line (with a Cancel control), and preserved `barcodeInput` when a barcode is not found.
- Verified with unit tests in `artifacts/store/src/__tests__/stk-wave2c-medium.test.ts`.
