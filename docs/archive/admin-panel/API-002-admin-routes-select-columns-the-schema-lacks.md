# API-002: Stocktake, reservation and receipt routes select columns that do not exist

Status: fixed
Severity: critical
Type: bug
Area: Admin API — stocktakes, stocktake lines, reservations, goods receipts, order notes
Files: artifacts/api-server/src/routes/admin/stocktakes.ts:16, artifacts/api-server/src/routes/admin/stocktake-lines.ts:19, artifacts/api-server/src/routes/admin/reservations.ts:20, artifacts/api-server/src/routes/admin/receipts.ts:147, artifacts/api-server/src/routes/admin/stocktake-lines.ts:48, artifacts/api-server/src/routes/admin/stocktakes.ts:84, artifacts/api-server/src/routes/admin/stocktakes.ts:90, artifacts/api-server/src/lib/stocktake-variance.ts:22, artifacts/api-server/src/routes/admin/orders.ts:235

## Problem
Three private copies of `requireStaffOrAdmin` select `users.name`, and several queries embed
`products(title)`. Neither column exists in the tracked schema: `public.users` has `full_name`
(`supabase/migrations/20261130061537_remote_schema.sql:768-776`, `schema.snapshot.txt:379-386`),
and `public.products` has no `title` (`remote_schema.sql:528-550`; titles live in `product_translations.title`).
PostgREST rejects a select that names an unknown column (42703). The middleware ignores the error, sees
`profile === null`, and answers 403. So every staff-gated stocktake, stocktake-line and reservation
route returns 403 for staff **and** for the owner.

## Evidence
- `stocktakes.ts:16`, `stocktake-lines.ts:19`, `reservations.ts:20`:
  `const { data: profile } = await (admin as any).from("users").select("role, name")...single();`
  followed by `if (profile?.role !== "admin" && profile?.role !== "staff") return 403`.
  This blocks `GET/POST /admin/stocktakes`, `GET/PATCH /admin/stocktakes/:id`, all three
  `/admin/stocktakes/:id/lines` routes, and all seven `/admin/reservations*` routes.
- `receipts.ts:147` embeds `products (id, title, ...)`. The error lands in `if (error || !receipt) return 404`
  (`receipts.ts:154`), so `GET /admin/receipts/:id` answers 404 for every existing receipt.
- `stocktake-lines.ts:46-52` selects `products(title)`; `if (!variant) return 400 "Variant not found"`. Even if the
  guard passed, no count line could be added.
- `stocktakes.ts:84` (`users(name)`) and `:90` (`products(title)`): errors are not read, so lines come back empty.
- `lib/stocktake-variance.ts:20-23` selects `users(name)` and ignores the error. The owner-only
  `GET /admin/stocktakes/:id/variance`, which uses `requireAdmin` and so passes, reports zero lines.
- `orders.ts:235` writes `orders.admin_notes`, which is absent from `remote_schema.sql` and
  `schema.snapshot.txt:174-187`. The write error is ignored and the route answers `{ success: true }`.
  (Known: draft PR #57 per `docs/STATUS.md`. `users.name` is listed there as a follow-up, `products(title)`
  is not.)
- No integration test calls these routes over HTTP. `tests/admin-routes.test.ts` only lists them, and the E2E
  `staff-access.spec.ts:63-64` only checks the URL.
- Overlaps with: STK-003.

## Impact
Stocktakes and deposits/reservations (warehouse M2b/M2c) cannot be used by anyone, and receipt detail
pages are always "not found". The owner's variance report would show an empty count. Order notes the
owner types are lost while the UI says "saved".

## Fix
Delete the private `requireStaffOrAdmin` copies in `stocktakes.ts`, `stocktake-lines.ts`, `reservations.ts`,
`receipts.ts`, `receipt-lines.ts` and `suppliers.ts`. Use `middlewares/requireStaffOrAdmin.ts` (it selects only
`role`). Where a display name is needed, select `full_name`. Replace `products(title)` with
`products(product_translations(lang_code, title))` as `counter-lookup.ts:54` does. Make the middlewares
treat a profile-query error as 500, not 403. Land PR #57 for `admin_notes`.

## Acceptance
- `GET /admin/stocktakes` and `GET /admin/reservations` return 200 for an owner and for a staff session (api-integration test).
- `POST /admin/stocktakes/:id/lines` adds a line for a tracked variant (api-integration test).
- `GET /admin/receipts/:id` returns 200 with line titles for an existing receipt.
- `GET /admin/stocktakes/:id/variance` returns the counted lines.
- `grep -rn "role, name\|users(name)\|products(title)\|products (id, title" artifacts/api-server/src` finds nothing.

## Resolution
Closed 2026-12-06 during the docs audit, after checking the code. No `users.name`, `users(name)` or `products(title)` select remains under `artifacts/api-server/src`. Order notes moved to `order_admin_notes` (#57). The STK and ORD rounds fixed the routes (`e5f2edb`, `a71580d`, `7cda7f0`), and `stk-api-routes-guards.test.ts` tests them. `routes/inventory.ts` keeps its own `requireStaffOrAdmin`, which was not part of this finding.
