# ORD-011: Orders CSV export is open to spreadsheet formula injection and breaks columns on unquoted phone values

Status: fixed
Severity: medium
Type: security
Area: Orders / CSV export API
Files: artifacts/api-server/src/routes/admin/orders.ts:30-43, artifacts/api-server/src/routes/admin/schemas.ts:110-113

## Problem
Export cells come straight from storefront checkout input (`customer_name`, `customer_phone`, `delivery_address`, `notes`). Text fields are quoted but a leading `=`, `+`, `-`, `@` is not neutralised, so a customer can submit a name like `=HYPERLINK(...)` that executes when the owner opens the file in Excel. `customer_phone` (any string up to 30 chars) is not quoted at all, so a comma in it shifts every following column. Headers and statuses are English-only.

## Evidence
- `orders.ts:34` `` `"${(o.customer_name ?? "").replace(/"/g, '""')}"` `` (no prefix escaping); `:35` `o.customer_phone ?? ""` unquoted; `:30` hardcoded English headers; `:33` raw `o.status`.
- `schemas.ts:110-113` `customer_name: z.string().min(1).max(200)`, `customer_phone: z.string().min(1).max(30)` — no character restrictions.

## Impact
An anonymous shopper can plant a formula that runs on the owner's machine (data exfiltration links, misleading values); malformed rows corrupt the owner's bookkeeping.

## Fix
Add one `csvCell(value)` helper in the API that quotes every cell, doubles quotes, and prefixes `'` when the value starts with `= + - @ \t \r`; use it for every column in `orders.ts:31-42`.

## Acceptance
- Unit test: `csvCell("=1+1")` → `"'=1+1"`; `csvCell("a,b")` → `"a,b"` quoted.
- An order whose phone contains a comma exports with the correct column count.

## Resolution
- Added `csvCell(value)` and `buildOrdersCsv(orders)` in `artifacts/api-server/src/routes/admin/orders.ts`, prefixing `'` when a value starts with `=`, `+`, `-`, `@`, `\t`, or `\r`, doubling embedded quotes, and wrapping every header and data cell (including `customer_phone` and `status`) in double quotes.
- Verified with unit tests in `artifacts/store/src/__tests__/ord-wave2b-medium.test.ts`.
