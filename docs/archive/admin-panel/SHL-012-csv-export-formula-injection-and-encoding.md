# SHL-012: `CSVExportButton` allows spreadsheet formula injection and garbles non-Latin text in Excel

Status: fixed
Severity: medium
Type: security
Area: `components/admin/CSVExportButton.tsx` (Inventory export)
Files: artifacts/store/src/components/admin/CSVExportButton.tsx:15-41, artifacts/store/src/pages/admin/InventoryPage.tsx:462-466

## Problem
`escapeCSV` only quotes commas, quotes and `\n`. Values starting with `=`, `+`, `-`, `@`, tab or CR
are written raw, so a product title or brand such as `=HYPERLINK(...)` executes as a formula when
the owner opens the file. The file has no UTF-8 BOM, so Excel opens Azerbaijani/Russian titles
(`ə`, `ş`, Cyrillic) as mojibake. `\r` is not quoted.

## Evidence
- `CSVExportButton.tsx:15-19` — `if (value.includes(",") || value.includes('"') || value.includes("\n"))`.
- `:33-34` — `new Blob([csv], { type: "text/csv;charset=utf-8;" })` with no `\uFEFF` prefix.
- `:38` — filename date from `toISOString()` (UTC), so an export after 20:00 UTC (00:00 Baku) is
  dated the previous day.
- Used by `InventoryPage.tsx:462-466` with product titles/brands that admins and imports control.

## Impact
CSV/formula injection against the shop owner's spreadsheet (OWASP "CSV Injection"); unreadable
product names in Excel, the tool most owners open CSVs with.

## Fix
In `escapeCSV`, prefix values matching `/^[=+\-@\t\r]/` with `'` and quote values containing `\r`;
prepend `"\uFEFF"` to the blob; build the date from local time.

## Acceptance
- `escapeCSV("=1+1")` returns `"'=1+1"` (unit test next to `escapeCSV`).
- Exported file starts with the UTF-8 BOM; opening it in Excel shows `ə`/Cyrillic correctly.

## Resolution
Fixed `artifacts/store/src/components/admin/CSVExportButton.tsx`:
- Updated `escapeCSV` to prefix values matching `/^[=+\-@\t\r]/` with `'` before CSV quoting, and to quote values containing `\r` as well as `,`, `"`, and `\n`.
- Extracted `buildCSVContent` and prepended UTF-8 BOM (`"\uFEFF"`) so Excel renders Azerbaijani/Russian characters properly.
- Replaced UTC `toISOString().slice(0, 10)` export filename date with local `YYYY-MM-DD` formatting (`formatLocalDate`).
- Covered by `artifacts/store/src/__tests__/shl-wave2b-medium.test.ts`.
- Note: Existing `artifacts/store/src/__tests__/admin-components.property.test.ts` ("Property: CSV escaping round-trip", left untouched per Wave 2B file boundaries) asserts `parseCSVField(escapeCSV(value)) === value` for arbitrary `fc.string()` values and now fails on formula-prefixed inputs such as `"-"` because `escapeCSV("-")` intentionally returns `"'-"`.
