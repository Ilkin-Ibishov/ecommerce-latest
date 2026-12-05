# STK-003: Stocktake routes select a non-existent `users.name` column, so every stocktake request is refused and the variance report is empty

Status: fixed
Severity: critical
Type: bug
Area: Stocktakes (API: stocktakes.ts, stocktake-lines.ts, lib/stocktake-variance.ts)
Files: artifacts/api-server/src/routes/admin/stocktakes.ts:16, artifacts/api-server/src/routes/admin/stocktakes.ts:84, artifacts/api-server/src/routes/admin/stocktake-lines.ts:19, artifacts/api-server/src/lib/stocktake-variance.ts:22, supabase/migrations/20261130061537_remote_schema.sql:768

## Problem
The local `requireStaffOrAdmin` copies in `stocktakes.ts` and `stocktake-lines.ts` select `role, name` from `users`, and
the line queries embed `users(name)`. The `users` table has `full_name`, not `name`. The profile query errors, `profile`
is `null`, and the middleware answers 403 to every staff member and owner. The variance endpoint (behind `requireAdmin`)
gets an error on the lines query, ignores it, and returns a report with no items.

## Evidence
- `.from("users").select("role, name")` (stocktakes.ts:16, stocktake-lines.ts:19) → `if (profile?.role !== "admin" && profile?.role !== "staff") return 403` (stocktakes.ts:17-19).
- `users` table columns: `id, phone, email, full_name, default_address, role, created_at, updated_at` (remote_schema.sql:768-780). No later migration adds `name`.
- Embeds: `... updated_at, users(name)` (stocktakes.ts:84, stocktake-variance.ts:22). In the variance lib the error is not read (`const { data: lines } = ...`), so `lines` is `null` and `items` is `[]`.
- Other code already uses the real column: `select("id, full_name")` (lib/inbox-queries.ts:193).
- Already listed as an un-started follow-up in `docs/STATUS.md` ("users.name is selected at stocktakes.ts:83 ..."); `reservations.ts:20` has the same bug (outside this area).

## Impact
Stocktakes cannot be listed, created or counted by anyone; the owner's variance review shows zero items and zero shrinkage
while `post_stocktake` (SQL) would still post real deltas — the owner would approve a count blind.

## Fix
Delete the local `requireStaffOrAdmin` copies in `stocktakes.ts` and `stocktake-lines.ts` and use the shared
`middlewares/requireStaffOrAdmin.ts` (selects only `role`); read the counter's name with `users(full_name)` and map it to
`counter_name`. In `computeStocktakeVariance`, throw when the lines query returns an error instead of treating it as empty.

## Acceptance
- A staff token gets 200 from `GET /admin/stocktakes` and 201 from `POST /admin/stocktakes/:id/lines`.
- `GET /admin/stocktakes/:id/variance` returns one item per counted variant with `counter_name` filled.
- A failing lines query makes the variance endpoint return an error, not an empty report.
- An integration test covers the staff list/create/count path.


## Resolution
- **What changed:** Removed private `requireStaffOrAdmin` copies from `stocktakes.ts` and `stocktake-lines.ts` in favor of shared `middlewares/requireStaffOrAdmin.ts` (which selects only `role` and returns 500 on profile-query error). Replaced `users(name)` with `users(full_name)` and `products(title)`/`categories(name)` with `product_translations`/`product_categories` in `stocktakes.ts`, `stocktake-lines.ts`, and `lib/stocktake-variance.ts`. Updated `computeStocktakeVariance` to throw when `stocktake_lines` or related queries return an error.
- **Commits:** `e5f2edb`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-api-routes-guards.test.ts` (`API-002: requireStaffOrAdmin returns 500 (not 403) when users profile query errors`, `STK-003/STK-005: computeStocktakeVariance throws on lines error, maps users.full_name, and loads opening costs`). Live HTTP integration test not run locally (no live Supabase/API server in offline checkout).
