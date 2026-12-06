# Admin Fix Round F — OpenAPI drift (API-014)

Branch: `claude/admin-fix-f-openapi-drift` (part 1), `claude/admin-fix-f2-openapi-operations` (part 2, below)

## Part 2 — operations, invariant, regeneration (API-014 closed)

Fixed: `API-014` (acceptance 1). Acceptance 2 (routes parse with generated Zod) is left as a follow-up in the archived task's `## Not fixed`.

- 69 operations added to `lib/api-spec/openapi.yaml` in six commits (118 operations in total): banners, brands, categories, comments, coupons; products, upload, orders; users, settings, whatsapp, usage, inbox, dashboard; inventory signals, availability, margins alias; variants, stock adjust, pages, product images; then the invariant. Request and response shapes were read from each route and its Zod schema.
- New check `admin-routes-in-openapi` in `scripts/audit/check-invariants.mjs`; no allowlist (every admin route is documented).
- Regenerated `lib/api-client-react` and `lib/api-zod`: 137 files, all under `generated/`. No caller needed a change; the store was not rewired.

Blocked / Assumptions / Not verified (part 2):
- Not verified: column lists of rows returned by `select("*")`; they are typed as free-form `AdminRecord`. The nullability of `phone`/`full_name` in `GET /admin/users`, of movement and variant fields, and of the `pages`/`page_translations` columns outside the selected names is assumed from the code, not from the schema.
- Not verified: no API server or database was available; nothing was exercised at runtime. Status codes listed are those the handlers and the shared middleware (`requireAdmin`, `requireStaffOrAdmin`, `validate`, `enforceQuota`, `sendDbError`) can send; 403 for a suspended store comes from `platformStatus`.
- Not modelled (Orval limits): multipart bodies of `POST /admin/upload` and `POST /admin/products/{id}/images/upload`; `limit`/`offset` of `GET /admin/variants/{id}/movements`.
- `POST /admin/stock/adjust` destructures `unit_cost` from the body but never uses it; it is not in the spec.
- Tests added: `invariant-admin-routes-in-openapi.test.ts` (6 tests). Deleted, renamed, moved or weakened: none. Migrations: none.

Command output (part 2, real):
- `pnpm --filter @workspace/api-spec run codegen`: both orval targets converted, `tsc --build` clean (run after every group; two earlier attempts failed on inline-body, multipart and query-type name clashes, fixed as described above).
- `pnpm run typecheck`: all packages Done, no errors.
- `pnpm run audit:invariants`: `ok admin-routes-in-openapi 0 total, 0 new`, "All invariant checks passed."
- `pnpm run docs:index`: "0 index file(s) written." on the second run.
- `pnpm test:unit -- --maxWorkers=2`: 157 of 159 files passed, 2 failed (2 of 1170 tests), both `Test timed out in 5000ms` (`stk-stocktake-audit-guards.test.ts`, and a test importing `receiptLinesRouter`); re-run alone, `stk-stocktake-audit-guards`, `stk-015-resolve-and-audit` and `stk-api-routes-guards` all pass. The new invariant test passes (6 of 6).

## Part 1

## Tasks fixed

None fully. `API-014` is partly fixed and stays open (see its `## Progress` and `## Not fixed`).

Changed in `lib/api-spec/openapi.yaml` (each checked against the route that defines it):
- `{items,total}` envelope for `GET /admin/suppliers`, `/admin/receipts`, `/admin/reservations`, `/admin/reservations/aged`, `/admin/bundles`, `/admin/counter/sales`; `total` added to `StocktakeList`; `GET /admin/counter/bundles` documented as an array.
- `limit`/`offset`/`q` parameters (`PaginationQuerySchema` in `lib/pagination.ts`), receipts `search` replaced by `q`, receipts status enum includes `reversed`, `active` on suppliers, `status`/`from`/`to` on counter sales, 400 responses for invalid pagination.
- `ErrorResponse.code` (optional).
- Regenerated `lib/api-client-react` and `lib/api-zod` (30 files changed, all under `generated/`).

## Tasks left open

`API-014`: the ~50 undocumented `/admin/*` operations, the route-vs-spec invariant, and switching routes to generated Zod schemas. Reason: out of the "tight diff" scope given for this round; adding them means hand-deriving request/response schemas for 15 route files.

## Blocked / Assumptions / Not verified

- Assumption: only `/admin/*` operations count for the "missing" list; storefront, platform and signup routes are outside the task text.
- Not verified: response item field shapes of the schemas I did not touch (`Supplier`, `GoodsReceipt`, `Reservation`) against the current handlers beyond the envelope; counter-sales items are left as free-form objects.
- Not verified: runtime behaviour (no API server or database available locally); changes are spec-only.
- Spec `listStocktakes` has no `search`; `q` is documented as the search parameter for it.

## Tests

None added, deleted, renamed, moved or weakened. No spec-vs-routes check exists yet.

## Migrations

None.

## Command output (real)

- `pnpm --filter @workspace/api-spec run codegen`: both orval targets "converted", `tsc --build` clean; 30 files changed (spec + `generated/`).
- `pnpm run typecheck`: api-server, store, supabase-types, scripts all Done, no errors.
- `pnpm run audit:invariants`: "All invariant checks passed."
- `pnpm run docs:index`: "0 index file(s) written." (all indexes ok).
- `pnpm test:unit -- --maxWorkers=3`: 152 files passed, 5 failed (5 of 1161 tests). Re-run with `--maxWorkers=2`: 4 failed, a different set, every one `Test timed out in 5000ms` (api-009-shl-017-auth, stk-stocktake-audit-guards, stk-wave2c-medium, db-redact, ord-cnt-wave2c-medium, cnt-003-admin-pages-route across the runs). Heavy-load timeouts on this machine; none touches `openapi.yaml` or generated code (the store imports none of the changed hooks). Not claimed as a clean pass.
