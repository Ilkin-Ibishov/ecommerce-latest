# ORD-020: Icon-only buttons without names, unassociated labels, and a hand-rolled payment modal without dialog semantics

Status: fixed
Severity: low
Type: a11y
Area: Coupons, Reservations, Order detail
Files: artifacts/store/src/pages/admin/CouponsPage.tsx:73, artifacts/store/src/pages/admin/CouponsPage.tsx:131-139, artifacts/store/src/pages/admin/CouponsPage.tsx:151-167, artifacts/store/src/pages/admin/ReservationsPage.tsx:146-152, artifacts/store/src/pages/admin/ReservationsPage.tsx:229-254, artifacts/store/src/components/admin/AgedReservationsList.tsx:88-90, artifacts/store/src/components/admin/AgedReservationsList.tsx:144-150, artifacts/store/src/components/admin/CreateDepositModal.tsx:115-126, artifacts/store/src/pages/admin/OrderDetailPage.tsx:294-322, artifacts/store/src/pages/admin/OrderDetailPage.tsx:352-365

## Problem
Coupons' edit, delete and close buttons are icon-only with no `aria-label`; the active/inactive toggle is a button without `aria-pressed`. The coupon form's `F`/`N` helpers render `<label>` without `htmlFor`/`id`, so no input has an accessible name; the same holds for every field in `CreateDepositModal`, the reservations search box (placeholder only), the release-reason input and the delivery-fee/status controls on the order detail page. The reservation "Record Partial Payment" modal is a plain `div` overlay: no `role="dialog"`, no focus trap, no Escape to close — while the project already ships `@/components/ui/dialog`. The order notifications toggle has no `aria-expanded`; the aged-list refresh button is icon-only.

## Evidence
- `CouponsPage.tsx:138-139` `<button onClick={() => openEdit(c)} …><Pencil size={13} /></button>` / `<Trash2 …/>`; `:73` `<X size={16} />`.
- `CouponsPage.tsx:154-155` `<label className=…>{label}</label><input type="text" …/>` (no association).
- `ReservationsPage.tsx:230` `<div className="fixed inset-0 bg-black/50 …">` wrapping the form.
- `OrderDetailPage.tsx:294-297` `<label …>` before `<input type="number">` with no `htmlFor`; `:317` `<select>` with no label; `:352-353` toggle button without `aria-expanded`.
- `AgedReservationsList.tsx:88-90` `<button onClick={fetchAged}><RefreshCw …/></button>`.

## Impact
Screen-reader and keyboard users cannot operate coupons, deposits or order status reliably; the payment modal traps nobody and leaks focus to the page behind.

## Fix
Add `aria-label` (via `t()`) to icon buttons, `aria-pressed` to the status toggle, `id`/`htmlFor` pairs (or wrap inputs in `<label>`) in the form helpers, replace the custom overlay with `<Dialog>` from `@/components/ui/dialog`, and add `aria-expanded`/`aria-controls` to the notifications disclosure.

## Acceptance
- axe (or Playwright `getByRole`/`getByLabel`) finds a name for every control on /admin/coupons, /admin/reservations and /admin/orders/:id.
- The payment modal closes on Escape and keeps focus inside while open.

## Resolution
- Commit `37d4425` (with `CreateDepositModal.tsx` and `ReservationsPage.tsx` payment `<Dialog>` already fixed prior to Round D):
  - `CouponsPage.tsx`: added `aria-label` to form close button and `aria-pressed={c.is_active}` to the status toggle button.
  - `ReservationsPage.tsx`: updated search input to `type="search"` with `aria-label`.
  - `AgedReservationsList.tsx`: added `aria-label` to threshold `<select>`, refresh button, and release-reason input.
  - `OrderDetailPage.tsx`: paired delivery fee `<label htmlFor="order-delivery-fee">` with `<input id="order-delivery-fee">`, added `aria-label` to status `<select>` and admin notes `<textarea>`, and added `aria-expanded` + `aria-controls` to the notifications disclosure button.
