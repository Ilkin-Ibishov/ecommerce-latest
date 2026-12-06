# ORD-019: Reservations and parts of the counter bypass t(): English and Azerbaijani strings are hardcoded

Status: fixed
Severity: medium
Type: i18n
Area: Reservations, Counter, Order detail
Files: artifacts/store/src/pages/admin/ReservationsPage.tsx:57-250, artifacts/store/src/components/admin/AgedReservationsList.tsx:45-172, artifacts/store/src/components/admin/CreateDepositModal.tsx:61-126, artifacts/store/src/components/admin/counter/PickupPanel.tsx:31-64, artifacts/store/src/components/admin/counter/VariantPicker.tsx:15, artifacts/store/src/components/admin/counter/VariantPicker.tsx:35, artifacts/store/src/pages/admin/CounterReceiptPage.tsx:16, artifacts/store/src/pages/admin/CounterReceiptPage.tsx:38-63, artifacts/store/src/pages/admin/OrderDetailPage.tsx:127, artifacts/store/src/pages/admin/OrderDetailPage.tsx:191, artifacts/store/src/pages/admin/OrderDetailPage.tsx:228, artifacts/store/src/pages/admin/OrderDetailPage.tsx:275, artifacts/store/src/pages/admin/OrderDetailPage.tsx:376-379

## Problem
artifacts/store/AGENTS.md: "No hardcoded UI strings. Every visible string uses t("key")". `ReservationsPage`, `AgedReservationsList` and `CreateDepositModal` do not import `useI18n` at all and are entirely English (titles, tabs, columns, buttons, `alert`/`confirm` texts, raw `effective_status` values). `PickupPanel`, `VariantPicker` and `CounterReceiptPage` are hardcoded Azerbaijani, while the sibling `ReceiptModal` uses `t()` — the same receipt prints in two languages depending on where it is opened. OrderDetailPage shows raw API codes (`delivery_fee_required`, `fee_closed`, `not_found`) as the error text, raw notification `status`/`channel`, a literal `"Product"`/`"unknown"`, and forces `az-AZ` for the print date.

## Evidence
- `ReservationsPage.tsx:107` "Deposits & Customer Holds", `:115` "New Counter Deposit (&lt; 1 min)", `:159-166` column headers, `:198` `{r.effective_status}`, `:57` `confirm(\`Collect final balance of …\`)`.
- `AgedReservationsList.tsx:73` "Owner's Aged Deposits & Holds", `:83-86` option labels, `:45` alert text.
- `CreateDepositModal.tsx:110` "New Counter Deposit / Reservation", `:61` error text.
- `PickupPanel.tsx:31` `` confirm(`${r.customer_name}: qalıq …`) ``, `:46` "Depozitli malın təhvili", `:53` "Axtar", `:64` "Təhvil ver".
- `VariantPicker.tsx:15` "Hansı variant?", `:35` `` `${item.available} mövcud` ``.
- `CounterReceiptPage.tsx:16` `{ cash: "Nağd", card: "Kart", other: "Digər" }`, `:47` "Satış #", `:59` "CƏMİ", `:63` "Çap et".
- `OrderDetailPage.tsx:127` `setError(data.error ?? …)` where the API sends codes (admin/orders.ts:94,98,132); `:191` `"unknown"`; `:228` `"az-AZ"`; `:275` `"Product"`; `:376,379` `n.channel`, `n.status`.

## Impact
Russian/English-speaking staff get mixed-language screens; owners see machine codes instead of messages; the `i18n-consistency` test cannot catch strings that never became keys.

## Fix
Add `Admin.Reservations.*` keys (az/ru/en) and convert the three reservation files; move PickupPanel/VariantPicker/CounterReceiptPage onto existing `Admin.Counter.*` keys (ReceiptModal already has most). Map API error codes and notification statuses to keys in OrderDetailPage; use `locale` for dates. Follow skill `locale-key-add`.

## Acceptance
- No literal user-visible text remains in the listed files (grep for JSX text nodes).
- Switching locale to ru translates the reservations page and the counter receipt page.
- `delivery_fee_required` shows a translated sentence.

## Resolution
Reservations page, aged list, deposit modal, counter pickup/variant picker/receipt page and OrderDetailPage use `Admin.Reservations/Counter/OrderDetail` keys; API error codes map to `Admin.OrderDetail.err_*`; dates use the admin locale.

Commit `7dd400e`. Test: `i18n-round-e-admin-strings.test.ts` (offline Vitest).
