# Admin Fix Round F — OpenAPI drift (API-014)

Branch: `claude/admin-fix-f-openapi-drift`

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
