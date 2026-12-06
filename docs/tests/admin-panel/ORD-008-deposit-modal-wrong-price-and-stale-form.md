# ORD-008: Deposit modal keeps the first variant's price after another item is picked and keeps the previous customer's data

Status: fixed
Severity: medium
Type: business
Area: Reservations / CreateDepositModal
Files: artifacts/store/src/components/admin/CreateDepositModal.tsx:44-47, artifacts/store/src/components/admin/CreateDepositModal.tsx:52-56, artifacts/store/src/components/admin/CreateDepositModal.tsx:97-99, artifacts/store/src/components/admin/CreateDepositModal.tsx:122-126

## Problem
On open the modal pre-selects the first variant and fills `agreedPrice` with its price. `handleVariantChange` only fills the price `if (!agreedPrice)`, which is never true after that, so choosing the actual item leaves the first item's price as the agreed price. After a successful create the state is not reset, so the next deposit opens with the previous customer's name, phone, deposit and notes. The variant picker is a plain `<select>` of every variant with no search (applies once ORD-001 is fixed).

Today this is masked by API-002 (every `/admin/reservations*` route answers 403 because the guard selects the missing `users.name`); it surfaces as soon as API-002 is fixed.

## Evidence
- `CreateDepositModal.tsx:44-47` `if (opts.length > 0 && !variantId) { setVariantId(opts[0].id); setAgreedPrice(String(opts[0].price)); }`
- `:52-56` `if (chosen && !agreedPrice) setAgreedPrice(String(chosen.price));`
- `:97-99` `setSaving(false); onCreated(); onClose();` — no reset of `customerName`, `customerPhone`, `paidAmount`, `notes`, `expiresAt`, `quantity`.
- `:122-126` one `<option>` per variant.

## Impact
Cashier records a deposit at the wrong agreed price (fulfilment then demands the wrong balance) or under the previous customer's name and phone.

## Fix
Set `agreedPrice` from the chosen variant whenever the variant changes unless the user has edited the price field (track a `priceTouched` flag). Reset all fields on successful create / on open. Replace the select with the counter lookup search (see ORD-001).

## Acceptance
- Choosing a different item updates the agreed price to that item's price.
- Reopening the modal after a create shows empty customer fields.

## Resolution
- `artifacts/store/src/components/admin/CreateDepositModal.tsx`: Replaced `<select>` with `/admin/counter/lookup` search, tracked `priceTouchedRef` so switching variants updates `agreedPrice` cleanly (and resets `agreedPrice`/`priceTouchedRef` when clicking Change), and called `resetForm()` on both open/close and successful submission (also invalidating in-flight lookup requests).
- Verified with unit tests in `artifacts/store/src/__tests__/ord-deposit-modal.test.ts` and `ord-wave2b-medium.test.ts`.
