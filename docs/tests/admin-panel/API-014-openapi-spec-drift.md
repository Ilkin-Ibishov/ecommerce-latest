# API-014: OpenAPI spec covers half the admin API and disagrees with what it does cover

Status: open
Severity: low
Type: design
Area: Admin API — contract (lib/api-spec/openapi.yaml, Orval codegen)
Files: lib/api-spec/openapi.yaml:179-195, lib/api-spec/openapi.yaml:495-506, artifacts/api-server/src/routes/admin/receipts.ts:36, artifacts/api-server/src/routes/admin/stocktakes.ts:30-32, artifacts/api-server/src/routes/admin/schemas.ts:1-13

## Problem
`openapi.yaml` is the source for the generated React hooks and Zod schemas. Only 47 of the 95 admin
operations registered in `routes/admin/` appear in it. The 48 undocumented ones are the older admin
surface: products (8 incl. upload), orders (4), users (3), settings (2), coupons (4), banners (4),
brands (5), categories (3), comments (2), whatsapp/notifications (3), inbox (3), inventory signals and
availability (5), usage (1), and the `/admin/margins` alias. Their request shapes live in hand-written
local schemas (`routes/admin/schemas.ts`, which say no matching api-zod schemas exist), so the front
end calls them with hand-typed fetches. Where a route is documented, the spec and the route disagree.

## Evidence
- Count from a script over `router.<method>("/admin/...")` vs `paths:` in `openapi.yaml`: 95 route operations,
  47 documented, 48 missing, 0 spec-only.
- `openapi.yaml:190` documents `GET /admin/receipts?search=`; `receipts.ts:36` reads only `status`, so `search` is ignored.
- `openapi.yaml:506` declares `status` as `enum: [draft, posted, cancelled]` for `GET /admin/stocktakes`; `stocktakes.ts:30-32` passes any
  string to `.eq("status", ...)` with no validation.
- Documented request bodies (`GoodsReceiptInput`, `CreateStocktakeRequest`, `CreateSupplierBody`, ...) generate
  `@workspace/api-zod` schemas that the routes never import (see API-010). The contract is published but not enforced.
- `GET /admin/reports/margins` is documented with `startDate`/`endDate`/`categoryId`; the route also accepts the
  undocumented aliases `from`/`to`/`category_id` and the undocumented path `/admin/margins` (`margins.ts:8-14`).

## Impact
The generated client and Zod schemas do not describe the API the admin panel uses. Front-end callers of
the undocumented routes have no types, so a field rename on the server breaks the panel at runtime with
no type error. Reviewers cannot use the spec to check behaviour.

## Fix
Add the 48 missing operations to `openapi.yaml` (request/response schemas taken from `routes/admin/schemas.ts`
and the handlers), regenerate (`pnpm --filter @workspace/api-spec run codegen`), and switch the routes to the
generated `@workspace/api-zod` schemas. Remove `search` from the receipts spec or implement it. Drop the
`/admin/margins` and `from`/`to` aliases once callers use the documented names.

## Acceptance
- A test or invariant check fails when a `router.<method>("/admin/...")` has no matching operation in `openapi.yaml`.
- Every admin route that reads a body or query parses it with the generated schema of its operation.

## Progress

Round F (2026-12-07) fixed the drift on the operations the spec already documents; the 48 missing operations are not added.
- List responses: `listSuppliers`, `listGoodsReceipts`, `listReservations`, `listAgedReservations`, `listBundles`, `listCounterSales` now document the `{items,total}` envelope the routes return (`SupplierList`, `GoodsReceiptList` changed from arrays; `StocktakeList` gained `total`); `listCounterBundles` is an array.
- Shared `PageLimit` (1..200, default 50), `PageOffset`, `SearchQuery` (`q`) parameters added to those lists, plus `active` (suppliers) and `status`/`from`/`to` (counter sales).
- `listGoodsReceipts`: `search` removed (the route reads `q`, via `parsePaginationQuery`); `status` enum `draft|posted|reversed` as the route validates it.
- `ErrorResponse` gained optional `code` (what `sendDbError` returns for mapped errors).
- The `search` query on `/admin/stocktakes` is now implemented as `q`; the `status` enum matches the route's Zod enum.

## Not fixed

- The 48+ undocumented admin operations (products, orders, users, settings, coupons, banners, brands, categories, comments, whatsapp, inbox, inventory signals, usage, upload) are still absent from `openapi.yaml`, so the route-vs-spec invariant check (acceptance 1) was not added: it would fail on every one of them. Round F's re-count over the current routes found about 149 route operations not in the spec, of which roughly 50 are `/admin/*` (the rest are storefront, platform and signup routes).
- Routes still do not parse with the generated `@workspace/api-zod` schemas (acceptance 2); the store still calls the undocumented routes with hand-typed fetches. No generated hook of the documented list operations is used by `artifacts/store`, so the corrected types affect no caller.
- `/admin/margins` and the `from`/`to`/`category_id` aliases stay: `MarginReportPage.tsx:185` still calls `/admin/margins`.
