# STK-010: Load failures are shown as "nothing found", and the margin report can display data for the wrong filter

Status: fixed
Severity: medium
Type: ux
Area: Receipts, suppliers, stocktakes, margin report, stocktake count
Files: artifacts/store/src/pages/admin/ReceiptsPage.tsx:38, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:30, artifacts/store/src/pages/admin/SuppliersPage.tsx:22, artifacts/store/src/pages/admin/StocktakesPage.tsx:39, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:46, artifacts/store/src/pages/admin/MarginReportPage.tsx:49, artifacts/store/src/pages/admin/MarginReportPage.tsx:54, artifacts/store/src/pages/admin/MarginReportPage.tsx:113, artifacts/store/src/components/admin/NewReceiptModal.tsx:33

## Problem
Every list in this area catches a failed request and renders the empty state, so a 403, 500 or network error looks exactly
like "no data". There is no error message and no retry. The margin report also re-fetches on every change of the date or
category inputs (the "Apply" button is redundant) with no guard against out-of-order responses, so a slow earlier request
can overwrite the result of a later one.

## Evidence
- `catch { setReceipts([]); }` (ReceiptsPage.tsx:38-39); `catch { setReceipt(null); }` → "No receipts found" (ReceiptDetailPage.tsx:30-31, 99-101); `catch { setSuppliers([]); }` (SuppliersPage.tsx:22-23); `catch { setStocktakes([]); }` (StocktakesPage.tsx:39-40); `catch { setKpis(null); }` → `t("Admin.Margins.empty")` (MarginReportPage.tsx:49-50, 151-154).
- `catch { setLocation("/admin/stocktakes"); }` — the count page silently bounces back to the list on any error (StocktakeCountPage.tsx:46-47).
- `NewReceiptModal` swallows a failed supplier load: `.catch(() => {})` (NewReceiptModal.tsx:33).
- Margin: `fetchReport` is a `useCallback` over `[isAdmin, from, to, categoryId]` (line 54) and `useEffect(() => { if (isAdmin) fetchReport(); }, [isAdmin, fetchReport])` (lines 56-58), so each input change fires a request; the Apply button (line 113) calls the same function again. Responses are applied unconditionally (`setKpis(data.kpis ...)`, line 46) with no abort or request id.
- The project's `useAdminList` hook already exposes an `error` state (lib/hooks/useAdminList.ts:122).

## Impact
Problems like STK-001/STK-003 stay invisible to the owner ("there are just no receipts"), support cannot diagnose them, and
the margin report can show figures that belong to a different date range than the one on screen.

## Fix
Keep an `error` state on each page and render an error panel with a retry button (or move the lists to `useAdminList`,
which already has one). In `MarginReportPage`, fetch only on Apply (or debounce) and ignore stale responses with an
`AbortController` per request.

## Acceptance
- With the API returning 500, each listed page shows an error message and a retry action, not the empty state.
- Changing the margin date twice quickly never leaves the KPIs of the first range on screen.

## Resolution
- Added `AbortController` + monotonic `requestSeqRef` guard in `artifacts/store/src/pages/admin/MarginReportPage.tsx` and switched filter execution to initial load + Apply submit so stale responses never overwrite newer ones.
- Updated `ReceiptsPage.tsx`, `ReceiptDetailPage.tsx`, `SuppliersPage.tsx`, `StocktakesPage.tsx`, `ReorderPage.tsx`, and `StocktakeCountPage.tsx` to render `role="alert"` error panels with Retry actions instead of empty states or silent redirects.
- Verified with unit tests in `artifacts/store/src/__tests__/stk-wave2c-medium.test.ts`.
