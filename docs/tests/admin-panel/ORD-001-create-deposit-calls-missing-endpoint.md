# ORD-001: New Counter Deposit cannot be created — modal loads variants from a route that does not exist

Status: fixed
Severity: critical
Type: bug
Area: Reservations / CreateDepositModal
Files: artifacts/store/src/components/admin/CreateDepositModal.tsx:34, artifacts/api-server/src/routes/admin/stocktakes.ts:75, artifacts/api-server/src/routes/admin/reservations.ts:141

## Problem
`CreateDepositModal` fills its variant `<select>` from `GET /admin/stocktakes/variants`. No such route is registered; the request is matched by `GET /admin/stocktakes/:id` with `id = "variants"`, which answers 404 "Stocktake not found". The modal swallows the non-OK response, the select stays empty, and every submit stops at "Please fill in variant, customer name, and phone."

Independent of API-002 (the reservations guard 403): even with that fixed, the modal has no variants to choose from.

## Evidence
- `CreateDepositModal.tsx:34` — `adminFetch(apiUrl("/admin/stocktakes/variants")).then((r) => r.ok ? r.json() : [])`
- `stocktakes.ts:75-80` — `router.get("/admin/stocktakes/:id", …)` → `.from("stocktakes").select("*").eq("id", id).single()`; on error `res.status(404).json({ error: "Stocktake not found" })`.
- `grep -rn "stocktakes/variants" artifacts/api-server` returns nothing; the only reference is the modal itself.
- `CreateDepositModal.tsx:60-62` — empty `variantId` → `setError("Please fill in variant, customer name, and phone.")`.

## Impact
The "New Counter Deposit" button on /admin/reservations is dead for owner and staff: no deposit can be recorded from the admin, so deposits are taken off-system or not at all, and stock is not held for the customer.

## Fix
Point the modal at a route that exists and is open to staff: reuse `GET /admin/counter/lookup?q=` (counter-lookup.ts:13, `requireStaffOrAdmin`, returns `variant_id`, `sku`, `title`, `price`, `available`) behind a search box instead of a full `<select>`. Surface a load failure in the modal instead of `catch(() => {})`.

## Acceptance
- Opening the modal as owner and as staff lists matching variants; a deposit can be created end to end.
- A failed variant load shows an error in the modal.
- E2E or component test: "CreateDepositModal creates a deposit" passes.

## Resolution
- **Commit:** `8899af2`
- **Changes:** Replaced the dead `GET /admin/stocktakes/variants` `<select>` fetch in `artifacts/store/src/components/admin/CreateDepositModal.tsx` with a debounced search input backed by `GET /admin/counter/lookup?q=` (`requireStaffOrAdmin`), surfacing lookup failures via `role="alert"`, updating `agreedPrice` on variant pick, resetting form state on close/submit, and guarding `Enter` with IME composition checks (`isComposing || keyCode === 229`).
- **Tests:** `artifacts/store/src/__tests__/ord-deposit-modal.test.ts` (`CreateDepositModal creates a deposit via /admin/counter/lookup`, `surfaces a failed variant lookup error in the modal`, `updates agreed price when changing variant and ignores Enter during IME composition`).
