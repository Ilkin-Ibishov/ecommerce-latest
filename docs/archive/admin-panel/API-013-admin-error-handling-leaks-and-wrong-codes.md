# API-013: Admin routes return raw Postgres errors, 500 for bad input, and no 404 for missing ids

Status: fixed
Severity: low
Type: defect
Area: Admin API — error handling (all routers)
Files: artifacts/api-server/src/middlewares/errorHandler.ts:15-25, artifacts/api-server/src/routes/admin/receipts.ts:154, artifacts/api-server/src/routes/admin/stocktakes.ts:143-148, artifacts/api-server/src/routes/admin/suppliers.ts:103-110, artifacts/api-server/src/routes/admin/counter-sales.ts:25-31, artifacts/api-server/src/routes/admin/users.ts:65

## Problem
The central `errorHandler` hides internal detail, but about 60 handlers bypass it with
`res.status(4xx|500).json({ error: error.message })`. That sends PostgREST/Postgres text (constraint
names, column names, SQL state text) to the browser. The status codes are inconsistent: the same
database condition comes back as 400 in one router and 500 in another, missing rows return 200 or 400,
and a real server failure can come back as 404.

## Evidence
- Count of `error: <x>.message` responses per file (`routes/admin/`): bundles 6, receipts 6, stocktakes 7, inventory-signals 5,
  products 4, suppliers 4, brands-management 3, receipt-lines 3, reservations 3, stocktake-lines 3, and 1 each in banners,
  categories, counter-lookup, counter-sales, coupons, margins, orders, users.
- `counter-sales.ts:25-31` `fail()` maps unknown codes to 500 and always returns `error.message` plus `code`.
- 500 for client errors: any non-uuid `:id` reaches Postgres (`22P02`) and comes back as 400 or 500 with the raw text,
  depending on the router. Unique violations on create (`products_slug_key`, `coupons_code_key`) come back as 400 with the
  constraint name instead of 409.
- Wrong 404 semantics:
  - `receipts.ts:154` `if (error || !receipt) return 404`: any query error, including API-002's, shows as "not found".
  - `stocktakes.ts:143-148`: `DELETE` with `.eq("status","draft")` answers `{ success: true }` when the id is unknown or
    the stocktake is posted (nothing deleted).
  - `suppliers.ts:103-110`: unknown id → `.single()` error → 400 with PostgREST text, not 404.
  - PATCH/DELETE on banners, categories, comments, coupons and products never check whether a row matched (API-006).
- `users.ts:65` returns `error.message` for the users list. `users.ts:272`/`:278` answer `400 {error:"not_found"}`
  for a malformed id or body.

## Impact
Low risk on its own, since only authenticated admins see it. The front end cannot tell "not found" from
"conflict" from "server broke", so it shows the wrong message or none. Schema details leak to anyone who
has a staff session.

## Fix
Add one helper in `lib/` (e.g. `sendDbError(res, err)`) that maps `PGRST116` → 404, `23505` → 409,
`23503` → 409, `22P02`/`23514` → 400, the `ST0xx` codes through the existing tables, and anything else to
`throw` so `errorHandler` answers a generic 500. Replace the `error: x.message` sites with it. Validate
`:id` as uuid up front (see API-010).

## Acceptance
- No admin response body contains a Postgres constraint or column name (grep the API test fixtures for `_key"`/`violates`).
- `DELETE /admin/stocktakes/<posted id>` returns 409; `<unknown uuid>` returns 404.
- `GET /admin/suppliers/<unknown uuid>` returns 404.

## Resolution
- Added `artifacts/api-server/src/lib/db-error.ts` (`mapDbError`, `sendDbError`) mapping `PGRST116` → `404`, `23505`/`23503` → `409`, `22P02`/`23514`/`23502` → `400`, `ST0xx` domain codes → `400`/`404`/`409` without SQL leaks, and unknown DB errors → `500 { error: "Internal server error" }` logged via `req.log?.error`.
- Adopted `sendDbError` across `artifacts/api-server/src/routes/admin/*` (removing raw `error.message` DB leaks), fixed `DELETE /admin/stocktakes/:id` to return `409` when non-draft and `404` when missing, added missing-row `404` checks on `banners` and `comments`, and verified `GET`/`PATCH`/`DELETE /admin/suppliers/:id` return `404` when missing and `400` on `22P02`.
- Up-front `:id` UUID pre-validation across all routes remains tracked separately by `API-010` (`22P02` now returns `400 { error: "invalid_input" }` uniformly).
- Verified with `artifacts/store/src/__tests__/api-013-db-error.test.ts` and existing admin router unit tests.
