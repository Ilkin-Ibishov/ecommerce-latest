# CNT Wave 1 (High Priority) Fix Notes

Branch: `fix/admin-cnt-ch` (branched from `claude/magaza-admin-panel-issues-dec719`)

## Tasks fixed

| ID | Summary | Commit |
|---|---|---|
| `CNT-001` | Put `requireAdmin` before multer on logo/favicon uploads, added category-specific `limits` (2 MB logo / 512 KB favicon, `files: 1`), and mapped `MulterError` (`LIMIT_FILE_SIZE` → `413`, other multer errors → `400`). | `93eba97` |
| `CNT-002` | Option (a) chosen (provisioning spec is deferred and `AdminLayout` is owned by SHL). Added a user-entered secret `<input type="password">` with show/hide toggle to `AdminSetupPage.tsx`, sent `secret` in POST `/bootstrap/admin`, translated all server/network errors via `bootstrapErrorKey()` + `t()`, fixed the stale comment in `bootstrap.ts`, added Zod `.safeParse()` + `x-bootstrap-secret` header fallback, and removed `as any` casts. | `6b7b6d7` |
| `CNT-003` | Added `GET /admin/pages/:id` behind `requireAdmin` returning full `page_translations(id, locale, title, content, meta_title, meta_description)`. Updated `PageEditorPage.tsx` to load via a single `GET /admin/pages/${pageId}` request, hydrate TipTap cleanly, and render an error state that blocks Save when loading fails. | `45530cb` |
| `CNT-004` | Updated `PageEditorPage.tsx` to track initial loaded translations per locale, normalize TipTap empty HTML (`<p></p>` / `<p><br></p>`), validate every edited non-empty locale has a title, and `PUT` all edited non-empty locales in `handleSave` while skipping untouched/empty locales. Fixed stale `slug` state on new-page creation and stabilized `loadPage` dependencies. | `45530cb` |
| `CNT-005` | Updated `UsersPage.tsx` to persist `role` in the URL query string (`parseUsersRoleFilter`, `buildUsersHref`), reset `page` to 1 on role change, keep `role` in pagination links, and key `UsersListView` by `${roleFilter}|${refreshKey}` so role filter changes and `AddStaffModal` completions refetch immediately without modifying `useAdminList.ts`. | `17b4980` |
| `CNT-006` | Hoisted `F` out of `BannersPage` render body to module-scoped `BannerTextField` with `useId()` `<label htmlFor>` association so inputs never unmount/blur on keystrokes. Also moved `setSaving(false)` into `finally` in `handleSave`. | `9a65e54` |

## Tasks left open

None of the assigned Wave 1 High-priority CNT tasks (`CNT-001`–`CNT-006`) remain open. (Medium/low CNT tasks and `CNT-017` i18n belong to later rounds.)

## Blocked / Assumptions / Not verified

- **SHL-003 dependency (`CNT-005`):** `artifacts/store/src/lib/hooks/useAdminList.ts` is owned by the SHL round (`SHL-003`) and was not modified on this branch. `UsersPage.tsx` uses the same keyed inner view pattern as `OrdersPage.tsx` and `AuditPage.tsx` so filtering and post-`AddStaffModal` refresh work immediately both before and after `SHL-003` merges.
- **Wave 2 i18n (`CNT-002`):** `artifacts/store/src/lib/i18n/messages/*.ts` were not modified per Wave 1 rules. `AdminSetupPage.tsx` reuses existing keys (`Admin.Coupons.labelCode`, `Auth.enterCode`, `Admin.Counter.notAllowed`, `Admin.Users.error.invalid_phone`, `Admin.Users.error.phone_reserved`, `Admin.Setup.description`, `Checkout.fieldRequired`). Wave 2 (`CNT-017`) can optionally introduce a dedicated `Admin.Setup.secretLabel` key.
- **Database / live integration tests (`api-integration`):** Not run locally because this checkout has no Supabase credentials or running API server; verified via offline unit/route/DOM Vitest suites (`store-unit` and `env-validation`).
- **Windows parallel worker contention in pre-existing `db-redact.test.ts`:** Under default parallel Vitest workers on Windows, the unrelated pre-existing `src/__tests__/db-redact.test.ts` (which spawns `node scripts/db/redact.mjs` per case) timed out at 5000 ms; it passed cleanly standalone (`4/4`) and in a full `pnpm test:unit -- --maxWorkers=2` run (`89/89` files, `882/882` tests). `db-redact.test.ts` was not modified.
- **Modern Web Guidance:** Queried `npx -y modern-web-guidance@latest search "form validation autofill"`, `search "modal dialog focus"`, and `retrieve "forms"` before editing UI components; applied `<label htmlFor>`/`id`/`name`, `autoComplete`, password reveal button with `aria-pressed`, `role="alert"` / `role="status"`, `aria-invalid`, and explicit `type="button"` on non-submit buttons.

## Tests added, changed, deleted, or weakened

### Added
- `artifacts/store/src/__tests__/cnt-001-site-settings-upload.test.ts` (6 tests):
  - `returns 403 before buffering on unauthenticated oversized logo upload`
  - `returns 403 before buffering on unauthenticated oversized favicon upload`
  - `returns 413 (not 500) when an admin uploads a logo over 2 MB`
  - `returns 413 (not 500) when an admin uploads a favicon over 512 KB`
  - `returns 415 when an admin uploads a non-image payload`
  - `accepts a valid small PNG logo upload from an admin`
- `artifacts/store/src/__tests__/cnt-002-admin-setup.test.ts` (4 tests):
  - `renders an empty password input for the bootstrap secret and toggles visibility`
  - `sends phone, name, and user-entered secret to POST /bootstrap/admin and shows translated success`
  - `translates 403 Forbidden and invalid_phone responses instead of rendering raw server strings`
  - `maps known server error codes via bootstrapErrorKey`
- `artifacts/store/src/__tests__/cnt-002-bootstrap-route.test.ts` (4 tests):
  - `fails closed with 403 when BOOTSTRAP_SECRET is unset`
  - `rejects wrong secret with 403`
  - `creates the first admin when body.secret matches BOOTSTRAP_SECRET`
  - `also accepts x-bootstrap-secret header when body.secret is omitted`
- `artifacts/store/src/__tests__/cnt-003-admin-pages-route.test.ts` (3 tests):
  - `returns 403 for non-admin requests`
  - `returns unpublished draft page with full translation content and SEO metadata`
  - `returns 404 when page does not exist`
- `artifacts/store/src/__tests__/cnt-003-004-page-editor.test.ts` (5 tests):
  - `loads an unpublished draft with full content in a single GET /admin/pages/:id request`
  - `shows an error and blocks Save when loading the page fails`
  - `saving an unchanged draft leaves translations untouched (does not overwrite with empty content)`
  - `persists edits across multiple locale tabs (AZ + RU) in one Save and skips untouched empty EN`
  - `normalizeEditorHtml treats TipTap empty paragraphs as empty and getLocalesToSave skips empty locales`
- `artifacts/store/src/__tests__/cnt-005-users-role-filter.test.ts` (4 tests):
  - `refetches with role=admin and resets page to 1 when selecting Admin in the role filter`
  - `refetches immediately after AddStaffModal creates a new staff member`
  - `preserves ?role=staff on initial load and keeps role in pagination links`
  - `parseUsersRoleFilter and buildUsersHref handle URL params cleanly`
- `artifacts/store/src/__tests__/cnt-006-banner-form-focus.test.ts` (2 tests):
  - `typing "Summer sale" into the banner title keeps focus and does not remount the input`
  - `keeps focus on subtitle, CTA text, and CTA URL inputs while typing`

### Changed
None.

### Deleted, renamed, moved, or weakened
None.

## Migrations added

None.

## Verification command outputs

### `pnpm run typecheck`

```text
> workspace@0.0.0 typecheck C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CNT-Wave-1-Fix-Builder-self-0a1a7ae4
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CNT-Wave-1-Fix-Builder-self-0a1a7ae4
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm run audit:invariants`

```text
> workspace@0.0.0 audit:invariants C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CNT-Wave-1-Fix-Builder-self-0a1a7ae4
> node scripts/audit/check-invariants.mjs

ok    ledger-only-stock-writes         0 total, 0 new
ok    rls-on-new-tables                0 total, 0 new
ok    no-silent-skips-in-migrations    0 total, 0 new
ok    no-has-variants-flag             0 total, 0 new
ok    no-customer-industry-naming      0 total, 0 new
ok    reservations-are-not-movements   0 total, 0 new
ok    on-hand-repair-setting-isolation 0 total, 0 new
ok    no-direct-variant-costs-writes   0 total, 0 new
ok    no-cost-column-on-staff-tables   0 total, 0 new
ok    no-private-columns-on-anon-grants 0 total, 0 new
ok    no-expected-quantity-on-staff-endpoints 0 total, 0 new
ok    security-definer-service-role-privileges 0 total, 0 new
ok    no-client-insert-policy-on-stock-movements 0 total, 0 new
ok    stocktake-mutations-check-draft-status 0 total, 0 new
ok    no-on-hand-reads-on-storefront   0 total, 0 new
ok    no-sensitive-columns-in-exposed-views 0 total, 0 new
ok    no-client-writes-on-counter-sale-payments 0 total, 0 new
ok    post-counter-sale-writes-payments 0 total, 0 new
ok    no-non-tracked-variant-movements 0 total, 0 new
ok    signals-have-one-derivation      0 total, 0 new
ok    no-undispatched-notification-type 0 total, 0 new
ok    i18n-keys-exist-in-dictionaries  0 total, 0 new
ok    no-auth-metadata-role-reads      0 total, 0 new
ok    role-written-only-by-users-route 0 total, 0 new
ok    m4b-no-functions-on-stock-or-sales 0 total, 0 new
ok    no-client-grants-on-admin-inbox-seen 0 total, 0 new
ok    delivery-fee-azn-writers         0 total, 0 new
ok    total-azn-writers                0 total, 0 new
ok    no-coalesce-delivery-fee         0 total, 0 new
ok    delivery-fee-single-source       0 total, 0 new
ok    orders-status-writers            0 total, 0 new

All invariant checks passed.
```

### `pnpm test:unit`

First run (default worker concurrency on Windows):
```text
 Test Files  1 failed | 88 passed (89)
      Tests  1 failed | 881 passed (882)
 FAIL   store-unit  src/__tests__/db-redact.test.ts > scripts/db/redact.mjs > hides secret values across table rows, env/json/colon pairs, tokens, and postgres URLs
 Error: Test timed out in 5000ms.
```

Full run with `--maxWorkers=2` (all 89 files / 882 tests, exit code 0):
```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CNT-Wave-1-Fix-Builder-self-0a1a7ae4
> vitest --run --project store-unit --project env-validation "--maxWorkers=2"

 ✓  store-unit  src/__tests__/db-redact.test.ts (4 tests) 2432ms
 ✓  store-unit  src/__tests__/cnt-001-site-settings-upload.test.ts (6 tests) 1843ms
 ✓  store-unit  src/__tests__/cnt-003-admin-pages-route.test.ts (3 tests) 2828ms
 ✓  store-unit  src/__tests__/cnt-002-bootstrap-route.test.ts (4 tests) 1835ms
 ✓  store-unit  src/__tests__/cnt-003-004-page-editor.test.ts (5 tests) 1308ms
 ✓  store-unit  src/__tests__/cnt-006-banner-form-focus.test.ts (2 tests) 2038ms
 ✓  store-unit  src/__tests__/cnt-005-users-role-filter.test.ts (4 tests) 2249ms
 ✓  store-unit  src/__tests__/cnt-002-admin-setup.test.ts (4 tests) 2063ms
 ✓  env-validation  tests/env-validation.test.ts (9 tests) 80ms

 Test Files  89 passed (89)
      Tests  882 passed (882)
   Start at  23:58:18
   Duration  188.87s (transform 11.68s, setup 0ms, collect 54.45s, tests 46.90s, environment 95.91s, prepare 76.21s)
```
