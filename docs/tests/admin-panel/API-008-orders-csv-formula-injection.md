# API-008: Orders CSV export allows spreadsheet formula injection

Status: fixed
Severity: medium
Type: security
Area: Admin API — orders export
Files: artifacts/api-server/src/routes/admin/orders.ts:31-47

## Problem
`GET /admin/orders/export` writes customer-supplied fields into the CSV after only doubling quotes.
`customer_name`, `delivery_address` and `notes` come from the public checkout. `customer_phone` is
written with no quoting at all. A value that starts with `=`, `+`, `-`, `@`, tab or CR is run as a
formula when the owner opens the file in Excel or LibreOffice (the BOM on line 47 is there so Excel
opens it directly).

## Evidence
- `orders.ts:34` `` `"${(o.customer_name ?? "").replace(/"/g, '""')}"` `` (same for address :36 and notes :37).
- `orders.ts:35` `o.customer_phone ?? ""`, unquoted. A comma in it shifts the columns.
- Order body limits only lengths: `customer_name` max 200, `notes` max 1000 (`routes/admin/schemas.ts:110-113`).
- Overlaps with: ORD-011, SHL-013.

## Impact
Any visitor who places an order can plant a formula that runs on the owner's computer when the export is
opened. It can exfiltrate other rows through `HYPERLINK`/`WEBSERVICE` or trick the owner into enabling
external content.

## Fix
Add one `csvCell(v)` helper in `orders.ts`. It converts to string, prefixes `'` when the first character is
one of `= + - @ \t \r`, doubles quotes and always wraps the value in quotes. Use it for every column,
including phone and status.

## Acceptance
- An order with `customer_name = "=HYPERLINK(\"http://x\")"` exports as `"'=HYPERLINK(""http://x"")"` (unit test on the helper).
- Every exported cell is quoted.

## Resolution
- Implemented `csvCell(value)` and `buildOrdersCsv(orders)` in `artifacts/api-server/src/routes/admin/orders.ts` so every exported cell is quoted, quotes are doubled, and formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) are neutralized with a leading `'`.
- Verified with unit tests in `artifacts/store/src/__tests__/ord-wave2b-medium.test.ts`.
