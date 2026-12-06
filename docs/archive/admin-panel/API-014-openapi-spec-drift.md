# API-014: OpenAPI spec covers half the admin API and disagrees with what it does cover

Status: fixed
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

## Resolution

Round F2 (2026-12-07). The spec now documents every `router.<method>("/admin/...")` operation: 69 added (118 operations in total), covering the older admin surface (products, upload, orders, users, settings, coupons, banners, brands, categories, comments, whatsapp and notification retry, inbox, dashboard summary, inventory signals and availability, usage, the `/admin/margins` alias) and the routes the original count missed (variants, stock adjust, CMS pages, product images). The count in the Problem section was 48; a re-count over the current routes found 69 missing.
- Request bodies, query parameters, path parameters, success bodies and the error statuses each route sends are taken from the handler and its Zod schema. Row bodies returned as-is from `select("*")` are typed as the free-form `AdminRecord`.
- New shared `components/responses` (`Unauthorized`, `Forbidden`, `ServerError`) and `IdPath` parameter; `AdminRecord`, `AdminRecordList`, `CreatedId` schemas.
- Invariant `admin-routes-in-openapi` in `scripts/audit/check-invariants.mjs`: fails when an `/admin` route registered under `artifacts/api-server/src/routes/` has no operation (method + path, parameter names ignored) in `lib/api-spec/openapi.yaml`. Fixture test: `artifacts/store/src/__tests__/invariant-admin-routes-in-openapi.test.ts` (6 tests). No allowlist was needed.
- Regenerated `lib/api-client-react` and `lib/api-zod` (137 files under `generated/`); `pnpm run typecheck` is clean, no caller needed a change.
- Commits: `fix(api-spec): <group> (API-014)`, six of them, on `claude/admin-fix-f2-openapi-operations`.

## Not fixed

- Acceptance 2 (routes parse with the generated `@workspace/api-zod` schemas) is not done. The routes still use their local Zod schemas (`routes/admin/schemas.ts`, inline schemas) and the store still calls the undocumented routes with hand-typed fetches, so the generated hooks of these operations are unused. Follow-up: switch the routes one group at a time, then the store callers. The contract is now published for all admin routes but still not enforced at runtime.
- `/admin/margins` and the `from`/`to`/`category_id` aliases stay (`MarginReportPage.tsx:185` calls `/admin/margins`); the alias is documented as deprecated `getMarginReportAlias`. The aliases on `/admin/reports/margins` itself are not documented.
- Two bodies cannot be typed. `POST /admin/upload` and `POST /admin/products/{id}/images/upload` take multipart/form-data; Orval emits `File`/`Blob` types the shared libs cannot compile, so the operations have no `requestBody` and the description says so. `GET /admin/variants/{id}/movements` accepts `limit`/`offset` but does not declare them: Orval gives the query type the same name as the path-parameter schema of an operation with both, which breaks the libs build.
- Rows from `select("*")` (banners, brands, coupons, notifications, ...) are free-form `AdminRecord`; their column lists were not read from the schema.
