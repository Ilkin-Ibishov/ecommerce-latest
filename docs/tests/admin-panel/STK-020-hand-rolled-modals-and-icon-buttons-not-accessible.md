# STK-020: Hand-rolled modals have no dialog semantics, Escape or focus handling; icon-only buttons and form fields have no accessible names

Status: fixed
Severity: medium
Type: a11y
Area: Receipts, suppliers, stocktakes (modals and tables)
Files: artifacts/store/src/components/admin/NewReceiptModal.tsx:80, artifacts/store/src/components/admin/SupplierModal.tsx:85, artifacts/store/src/components/admin/NewStocktakeModal.tsx:55, artifacts/store/src/components/admin/StocktakeTypoModal.tsx:13, artifacts/store/src/components/admin/NewReceiptModal.tsx:93, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:157, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:218, artifacts/store/src/components/admin/ReceiptLinesTable.tsx:85, artifacts/store/src/pages/admin/SuppliersPage.tsx:134, artifacts/store/src/components/admin/StocktakeRecentLines.tsx:28

## Problem
The four modals in this area are plain `div`s with a fixed overlay: no `role="dialog"`/`aria-modal`, no labelled title, no
Escape to close, no focus moved into the dialog or returned on close, and the page behind stays reachable by Tab. Their
close buttons are an `X` icon with no accessible name. Form labels are not associated with their inputs. Several
icon-only action buttons rely on an English `title` only, and the count page's back link and ± buttons have no name at all.

## Evidence
- Modal roots: `<div className="fixed inset-0 z-50 ...">` with no role/aria (NewReceiptModal.tsx:80, SupplierModal.tsx:85, NewStocktakeModal.tsx:55, StocktakeTypoModal.tsx:13). None registers a keydown handler.
- Close buttons: `<button onClick={onClose} ...><X size={18} /></button>` (NewReceiptModal.tsx:84-86, SupplierModal.tsx:91-93, NewStocktakeModal.tsx:62-64).
- Labels without `htmlFor`/nesting: NewReceiptModal.tsx:93, 103, 108, 127; SupplierModal.tsx:100, 107, 112, 119, 125; NewStocktakeModal.tsx:71, 106. The typo modal's number input has no label (StocktakeTypoModal.tsx:20-25); the receipt scanner's quantity input has only `title` (ReceiptScannerBar.tsx:77-86).
- Icon-only controls: back link `<ArrowLeft size={22} />` (StocktakeCountPage.tsx:156-158), `<Minus/>`/`<Plus/>` buttons (lines 218, 220); `title="Delete line"` (ReceiptLinesTable.tsx:85-87); `title="Edit"`/`title="Delete"` (SuppliersPage.tsx:134-147); fix/recount buttons (StocktakeRecentLines.tsx:28-43).
- Status tabs are buttons without `aria-pressed`/tab semantics (ReceiptsPage.tsx:69-79, SuppliersPage.tsx:84-95, StocktakesPage.tsx:70-82).
- The project already ships Radix-based primitives (`src/components/ui/`, per artifacts/store/AGENTS.md) and `<ConfirmDialog>`.

## Impact
Keyboard and screen-reader users cannot reliably open, use or leave these dialogs, and hear "button" with no name for most
row actions; on a phone the stocktake ± controls are unlabelled.

## Fix
Rebuild the four modals on the shadcn/Radix `Dialog` from `src/components/ui/` (or the native `<dialog>` element with
`showModal()`), which gives role, focus trap, Escape and focus return. Give every icon-only control an `aria-label` from
`t()`; associate labels with `htmlFor`/`id`; mark the status filters with `aria-pressed`.

## Acceptance
- Each modal is announced as a dialog with its title, traps focus, closes on Escape and returns focus to its opener.
- axe (Playwright `@axe-core`) reports no "button-name" or "label" violations on receipts, suppliers, stocktakes and count pages.

## Resolution
- Commit `b600309` (with `NewReceiptModal.tsx`, `SupplierModal.tsx`, `ReceiptLinesTable.tsx`, and `StocktakeRecentLines.tsx` already fixed prior to Round D):
  - `NewStocktakeModal.tsx`: rebuilt on `@/components/ui/dialog` and paired `htmlFor`/`id` for title and notes inputs.
  - `StocktakeTypoModal.tsx`: rebuilt on `@/components/ui/dialog` with `aria-label="Counted quantity"`.
  - `ReceiptScannerBar.tsx`: added `aria-label` to barcode and quantity inputs.
  - `StocktakeCountPage.tsx`: added `aria-label` to back link, barcode input, minus/plus buttons, and counted quantity input.
  - `ReceiptsPage.tsx`, `SuppliersPage.tsx`, `StocktakesPage.tsx`: added `aria-pressed` to status filter buttons.
- Test: `StocktakeTypoModal exposes dialog role and labelled quantity input (STK-020)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
