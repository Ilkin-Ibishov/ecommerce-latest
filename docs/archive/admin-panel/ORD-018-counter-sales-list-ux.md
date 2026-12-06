# ORD-018: Counter sales list voids via window.prompt, has no loading/empty/error states, and allows double submit

Status: fixed
Severity: medium
Type: ux
Area: Counter / CounterSalesPage, PickupPanel, CounterReceiptPage
Files: artifacts/store/src/pages/admin/CounterSalesPage.tsx:41-44, artifacts/store/src/pages/admin/CounterSalesPage.tsx:56-68, artifacts/store/src/pages/admin/CounterSalesPage.tsx:79-80, artifacts/store/src/pages/admin/CounterSalesPage.tsx:115, artifacts/store/src/components/admin/counter/PickupPanel.tsx:23-27, artifacts/store/src/pages/admin/CounterReceiptPage.tsx:29-38

## Problem
Voiding a sale (irreversible, owner-only) uses `window.prompt` for the reason, not the project's `ConfirmDialog`. "Post pending stock" and "Void" have no in-flight state, so double clicks send two requests. The list swallows fetch errors (`.catch(() => {})`), shows no loading indicator and renders an empty table body with no empty-state message. The pick-up search shows nothing on failure or no results. The receipt page shows "Yüklənir…" forever on a 404 or network error.

## Evidence
- `CounterSalesPage.tsx:41-44` `.then((r) => (r.ok ? r.json() : [])).then(setSales).catch(() => {})`.
- `:65-68` `const reason = prompt(...)`; `:56-63` `act` has no pending flag; `:79-80` buttons have no `disabled`.
- `:115` `<tbody>{(tab === "all" ? sales : flagged.sales).map(row)}</tbody>` — no empty row.
- `PickupPanel.tsx:23-27` `setFound(res.ok ? await res.json() : [])` — no message for error or zero results.
- `CounterReceiptPage.tsx:30` `.then((r) => (r.ok ? r.json() : null)).then(setSale).catch(() => {})`; `:38` `if (!sale) return <p>Yüklənir…</p>`.

## Impact
Owner can void a sale with a stray Enter on a browser prompt, cannot tell an empty day from a failed load, and a missing receipt spins forever.

## Fix
Use `useConfirm()` + `<ConfirmDialog>` with a required reason field for void; track a per-row pending id and disable its buttons; render `<TableEmptyState>` and an error message; give PickupPanel and CounterReceiptPage explicit error/empty states.

## Acceptance
- Void opens the confirm dialog; Cancel sends nothing.
- A failed sales fetch shows an error; an empty list shows an empty-state row.
- /admin/counter/receipt/<unknown id> shows a not-found message.

## Resolution
- Updated `artifacts/store/src/pages/admin/CounterSalesPage.tsx`:
  - Replaced `window.prompt` voiding with an accessible native `<dialog>` confirmation modal containing a required reason input, inline validation/server error alert, Cancel/Confirm controls, and disabled state while in-flight.
  - Added `pendingId` tracking to disable row action buttons during in-flight requests and prevent double-submit.
  - Added explicit `loading`, `loadError` + Retry, and `<TableEmptyState>` states in the sales table (scope limited to `CounterSalesPage.tsx`; `PickupPanel.tsx` and `CounterReceiptPage.tsx` were outside this task's file boundary).
- Added unit tests in `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
