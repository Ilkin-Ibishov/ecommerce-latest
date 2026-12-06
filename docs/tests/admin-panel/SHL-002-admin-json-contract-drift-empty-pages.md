# SHL-002: Untyped `adminJson` (`Promise<any>`) lets API contract drift ship: Suppliers, Receipts and Margins render empty

Status: fixed
Severity: high
Type: bug
Area: shared fetch layer (`lib/admin-fetch.ts`); root cause of STK-001, STK-007, STK-008
Files: artifacts/store/src/lib/admin-fetch.ts:16-21, artifacts/store/src/pages/admin/SuppliersPage.tsx:20-23, artifacts/api-server/src/routes/admin/suppliers.ts:41, artifacts/store/src/pages/admin/ReceiptsPage.tsx:36-39, artifacts/api-server/src/routes/admin/receipts.ts:97, artifacts/store/src/pages/admin/MarginReportPage.tsx:45-49, artifacts/api-server/src/routes/admin/margins.ts:97-111, artifacts/store/src/components/admin/NewReceiptModal.tsx:29-33

## Problem
Root-cause finding. The page-level symptoms are filed as STK-001 (receipts), STK-007
(suppliers) and STK-008 (margin contributors); fix those there, fix the typing here.
`adminJson()` returns `Promise<any>`, so pages read response keys the API never sends and
typecheck cannot notice. Three screens read a wrapper key from an endpoint that returns a bare
array or differently named fields, fall back to `[]`/`null`, and render their empty state forever.

## Evidence
- `admin-fetch.ts:16` — `export async function adminJson(...): Promise<any>`.
- Suppliers: page does `setSuppliers(data.suppliers ?? [])` (`SuppliersPage.tsx:21`); API does
  `return res.json(data ?? [])` — a bare array (`suppliers.ts:41`). `data.suppliers` is always
  `undefined` → list always empty. Same read in `NewReceiptModal.tsx:30`
  (`(res.suppliers ?? []).filter(...)`) → supplier dropdown is always empty when creating a receipt.
- Receipts: page does `setReceipts(data.receipts ?? [])` (`ReceiptsPage.tsx:37`); API does
  `return res.json(results)` — a bare array (`receipts.ts:97`). List always empty.
- Margins: page reads `data.kpis`, `data.top_contributors`, `data.bottom_contributors`
  (`MarginReportPage.tsx:46-48`); API returns `total_revenue`, `total_cogs`, …,
  `best_contributors`, `worst_contributors` and no `kpis` key (`margins.ts:97-111`). KPIs are
  `null` and both contributor tables are empty for every date range.
- None of these surface an error: each `catch` sets the empty value (`SuppliersPage.tsx:22-23`,
  `ReceiptsPage.tsx:38-39`, `MarginReportPage.tsx:49-50`).

## Impact
The owner cannot see or manage suppliers, cannot see any goods receipt in the list, cannot pick a
supplier for a new receipt, and the margin report shows nothing — while every screen looks like
"no data yet". Purchasing and margin analysis are unusable.

## Fix
Make the shape one fact: either change the three API handlers to return the wrapped shape the
pages expect, or change the pages to read what the API returns. Then type the boundary: give
`adminJson` a generic `adminJson<T>(...)`: `Promise<T>` (or a Zod schema argument) and declare the
response types next to the route schemas, so a future drift fails `pnpm run typecheck`.

## Acceptance
- With one supplier and one receipt in the DB, `/admin/suppliers` and `/admin/receipts` list them.
- New receipt modal offers active suppliers.
- `/admin/margins` shows non-null KPIs for a range containing sales.
- `adminJson` no longer returns `any`; a unit test feeds each handler's real response shape to the
  page's parser.

## Resolution
- Typed `adminJson<T = unknown>(input: RequestInfo | URL, init?: RequestInit): Promise<T>` (and `adminFetch`) in `artifacts/store/src/lib/admin-fetch.ts` with no `any`.
- Updated all `adminJson` call sites across `artifacts/store/src/` to pass explicit `<ResponseType>` generics matching the backend route responses.
- Updated `MarginReportPage.tsx`, `MarginKpis.tsx`, and `MarginContributorsTable.tsx` to consume the real `/admin/margins` response shape and surface load errors with retry instead of falling back to the empty state.
- Added offline unit test `artifacts/store/src/__tests__/shl-002-admin-json-margins.test.ts` verifying typed `adminJson<T>` and `MarginReportPage` parsing.
