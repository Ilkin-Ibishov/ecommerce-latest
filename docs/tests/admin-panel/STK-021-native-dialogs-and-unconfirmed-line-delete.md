# STK-021: Receipt line delete has no confirmation or in-flight guard; irreversible actions use browser confirm/prompt/alert instead of ConfirmDialog

Status: fixed
Severity: low
Type: ux
Area: Receipts, suppliers, stocktakes
Files: artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:54, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:41, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:67, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:80, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:126, artifacts/store/src/pages/admin/SuppliersPage.tsx:34, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:54, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:135

## Problem
Deleting a receipt line fires immediately on one click with no confirmation, and adding/deleting lines has no in-flight
state, so repeated clicks send repeated requests. The irreversible actions (post receipt, reverse receipt, post stocktake,
delete supplier, recount) use `window.confirm`/`window.prompt` and report failures with `alert()`, contrary to the
project rule (`useConfirm()` + `<ConfirmDialog>`). The reversal prompt does not say what reversing does, ignores the
already-translated `confirmReverse`/`reasonPlaceholder`/`reversalReasonRequired` keys, and an empty reason just silently
cancels.

## Evidence
- `handleDeleteLine` sends `DELETE` straight away (ReceiptDetailPage.tsx:54-64); `handleAddLine` likewise (41-52); neither sets a busy flag.
- `window.confirm(t("Admin.Receipts.confirmPost"))` (line 67); `window.prompt(t("Admin.Receipts.reversalReason"))` and `if (!reason || !reason.trim()) return;` (lines 80-81); `alert(err.message)` (lines 50, 62, 73, 90).
- Unused keys `Admin.Receipts.confirmReverse`, `reasonPlaceholder`, `reversalReasonRequired` exist in `lib/i18n/messages/en.ts` and are referenced nowhere in `src`.
- `window.confirm` for supplier delete (SuppliersPage.tsx:34) and `alert` (line 39); hardcoded `confirm("Are you sure you want to post this stocktake? ...")` (StocktakeVariancePage.tsx:54) and `alert` (line 49); `confirm(\`Recount shelf for ...\`)` (StocktakeCountPage.tsx:135).
- The reverse button has `disabled={actionLoading}` but no disabled styling (ReceiptDetailPage.tsx:126-128).
- Rule: "Destructive actions confirm with `useConfirm()` + `<ConfirmDialog>`" (artifacts/store/AGENTS.md); hook at lib/hooks/useConfirm.ts:74.

## Impact
A slip of the finger deletes a scanned line; double clicks add duplicate lines; native dialogs cannot be translated or
styled, block the tab, and on some mobile browsers are suppressed after repeated use, turning confirmations into no-ops.

## Fix
Use `useConfirm()` + `<ConfirmDialog>` for line delete, post, reverse (with a reason textarea and the existing keys), post
stocktake, supplier delete and recount. Replace `alert()` with the page's inline error area or a toast. Add a busy state to
add/delete line and disable the controls while it is set.

## Acceptance
- Deleting a receipt line asks for confirmation; double-clicking add or delete sends one request.
- No `window.confirm`, `window.prompt`, `confirm(` or `alert(` remains in the files listed.
- Reversing requires a non-empty reason in the dialog and explains the effect using `Admin.Receipts.confirmReverse`.

## Resolution
- Commit `b600309` (with `SuppliersPage.tsx`, `StocktakeVariancePage.tsx`, and `StocktakeCountPage.tsx` already using `useConfirm()`/`<ConfirmDialog>` prior to Round D):
  - `ReceiptDetailPage.tsx`: added `lineBusy` in-flight guard on `handleAddLine` / `handleDeleteLine`, wired `handleDeleteLine` through `useConfirm()` + `<ConfirmDialog>`, replaced `window.prompt` in `handleReverse` with a `@/components/ui/dialog` modal using `Admin.Receipts.confirmReverse`, `reasonPlaceholder`, and `reversalReasonRequired`, and added `disabled:opacity-50` to the Reverse button.
