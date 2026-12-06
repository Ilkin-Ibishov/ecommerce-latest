# CNT Wave 1 (High Priority) Fix Notes

Branch: `fix/admin-cnt-ch` (branched from `claude/magaza-admin-panel-issues-dec719`)

## Tasks fixed

| ID | Summary | Commit |
|---|---|---|
| `CNT-001` | Put `requireAdmin` before multer on logo/favicon uploads, added category-specific `limits` (2 MB logo / 512 KB favicon, `files: 1`), and mapped `MulterError` (`LIMIT_FILE_SIZE` → `413`, other multer errors → `400`). | `93eba97` |
| `CNT-002` | Option (a) chosen (provisioning spec is deferred and `AdminLayout` is owned by SHL). Added a user-entered secret `<input type="password">` with show/hide toggle (`aria-pressed`, distinct `aria-label`) to `AdminSetupPage.tsx`, kept submit disabled on empty/whitespace-only inputs, sent exact `secret` (untrimmed) in POST `/bootstrap/admin`, translated all server/network errors via `bootstrapErrorKey()` + `t()`, fixed the stale comment in `bootstrap.ts`, verified `BOOTSTRAP_SECRET` with `timingSafeEqual` **before** Zod `.safeParse()` (preventing a 400 schema oracle for unauthenticated callers), added `x-bootstrap-secret` header fallback, and removed `as any` casts. | `6b7b6d7`, audit cleanup commit |
| `CNT-003` | Added `GET /admin/pages/:id` behind `requireAdmin` returning full `page_translations(id, locale, title, content, meta_title, meta_description)` (handling `22P02` → `404` and DB failure → `500`). Updated `PageEditorPage.tsx` to load via a single `GET /admin/pages/${pageId}` request, hydrate TipTap cleanly, and render an error state that blocks Save when loading fails. | `45530cb`, audit cleanup commit |
| `CNT-004` | Updated `PageEditorPage.tsx` to track initial loaded translations per locale, normalize TipTap empty HTML (`<p></p>` / `<p><br></p>`), validate every edited non-empty locale has a title, and `PUT` all edited non-empty locales in `handleSave` while skipping untouched/empty locales. Fixed stale `slug` state on new-page creation and stabilized `loadPage` dependencies. | `45530cb`, audit cleanup commit |
| `CNT-005` | Updated `UsersPage.tsx` to persist `role` in the URL query string (`parseUsersRoleFilter`, `buildUsersHref`), reset `page` to 1 on role change, keep `role` in pagination links, lift the role `<select>` above the keyed `UsersListView` so changing roles never drops keyboard focus, and key `UsersListView` by `${roleFilter}|${refreshKey}` so role filter changes and `AddStaffModal` completions refetch immediately without modifying `useAdminList.ts`. | `17b4980`, audit cleanup commit |
| `CNT-006` | Hoisted `F` out of `BannersPage` render body to module-scoped `BannerTextField` with `useId()` `<label htmlFor>` association so inputs never unmount/blur on keystrokes. Also moved `setSaving(false)` into `finally` in `handleSave`. | `9a65e54` |

## Tasks left open

None of the assigned Wave 1 High-priority CNT tasks (`CNT-001`–`CNT-006`) remain open. (Medium/low CNT tasks and `CNT-017` i18n belong to later rounds.)

## Blocked / Assumptions / Not verified

- **Concurrent bootstrap TOCTOU (`CNT-002`):** Concurrent multi-instance `POST /bootstrap/admin` race conditions (e.g., guarding first-admin creation with a Postgres advisory lock / constraint inside `set_user_role`) are a pre-existing DB-level concern and are out of scope for Wave 1 (no migration allowed in this round).
- **SHL-003 dependency (`CNT-005`):** `artifacts/store/src/lib/hooks/useAdminList.ts` is owned by the SHL round (`SHL-003`) and was not modified on this branch. `UsersPage.tsx` lifts the role `<select>` above the keyed `UsersListView` (preserving focus on role change) so filtering and post-`AddStaffModal` refresh work immediately both before and after `SHL-003` merges; once `SHL-003` adds `deps`/`refetch` to `useAdminList`, the `key` remount can be removed.
- **Wave 2 i18n (`CNT-002`):** `artifacts/store/src/lib/i18n/messages/*.ts` were not modified per Wave 1 rules. `AdminSetupPage.tsx` reuses existing keys (`Admin.Coupons.labelCode`, `Platform.actions.viewDetail`, `Auth.enterCode`, `Admin.Counter.notAllowed`, `Admin.Users.error.invalid_phone`, `Admin.Users.error.phone_reserved`, `Admin.Setup.description`, `Checkout.fieldRequired`). Wave 2 (`CNT-017`) can optionally introduce dedicated `Admin.Setup.secretLabel` / show-hide toggle keys.
- **Database / live integration tests (`api-integration`):** Not run locally because this checkout has no Supabase credentials or running API server; verified via offline unit/route/DOM Vitest suites (`store-unit` and `env-validation`).
- **Windows parallel worker contention in pre-existing `db-redact.test.ts`:** Under default parallel Vitest workers on Windows, the unrelated pre-existing `src/__tests__/db-redact.test.ts` (which spawns `node scripts/db/redact.mjs` per case) timed out at 5000 ms; it passed cleanly standalone (`4/4`) and in full `pnpm test:unit -- --maxWorkers=2` runs (`90/90` files, `886/886` tests). `db-redact.test.ts` was not modified.
- **Modern Web Guidance:** Queried `npx -y modern-web-guidance@latest search "form validation autofill"`, `search "modal dialog focus"`, and `retrieve "forms"` before editing UI components; applied `<label htmlFor>`/`id`/`name`, `autoComplete`, password reveal button with `aria-pressed` and distinct `aria-label`, `role="alert"` / `role="status"`, `aria-invalid`, and explicit `type="button"` on non-submit buttons.

## Tests added, changed, deleted, or weakened

### Added (8 files, 32 tests; every new file <= 200 lines)
- `artifacts/store/src/__tests__/cnt-001-site-settings-upload.test.ts` (6 tests, 192 lines):
  - `returns 403 before buffering on unauthenticated oversized logo upload`
  - `returns 403 before buffering on unauthenticated oversized favicon upload`
  - `returns 413 (not 500) when an admin uploads a logo over 2 MB`
  - `returns 413 (not 500) when an admin uploads a favicon over 512 KB`
  - `returns 415 when an admin uploads a non-image payload`
  - `accepts a valid small PNG logo upload from an admin`
- `artifacts/store/src/__tests__/cnt-002-admin-setup.test.ts` (4 tests, 131 lines):
  - `renders an empty password input for the bootstrap secret and toggles visibility`
  - `sends phone, name, and exact user-entered secret to POST /bootstrap/admin and shows translated success`
  - `translates 403 Forbidden and invalid_phone responses instead of rendering raw server strings`
  - `maps known server error codes via bootstrapErrorKey`
- `artifacts/store/src/__tests__/cnt-002-bootstrap-route.test.ts` (6 tests, 170 lines):
  - `fails closed with 403 when BOOTSTRAP_SECRET is unset`
  - `rejects wrong secret with 403`
  - `creates the first admin when body.secret matches BOOTSTRAP_SECRET`
  - `also accepts x-bootstrap-secret header when body.secret is omitted`
  - `returns 403 before 400 when secret is wrong even with an invalid body schema`
  - `returns 403 bootstrap_disabled when an admin already exists`
- `artifacts/store/src/__tests__/cnt-003-admin-pages-route.test.ts` (5 tests, 149 lines):
  - `returns 403 for non-admin requests`
  - `returns unpublished draft page with full translation content and SEO metadata`
  - `returns 404 when page does not exist`
  - `returns 404 when Postgres reports invalid UUID syntax (22P02)`
  - `returns 500 on generic database failure`
- `artifacts/store/src/__tests__/cnt-003-page-editor-load.test.ts` (3 tests, 144 lines — split from `cnt-003-004-page-editor.test.ts` to stay under 200 lines):
  - `loads an unpublished draft with full content in a single GET /admin/pages/:id request`
  - `shows an error and blocks Save when loading the page fails`
  - `saving an unchanged draft leaves translations untouched (does not overwrite with empty content)`
- `artifacts/store/src/__tests__/cnt-004-page-editor-save.test.ts` (2 tests, 171 lines — split from `cnt-003-004-page-editor.test.ts` to stay under 200 lines):
  - `persists edits across multiple locale tabs (AZ + RU) in one Save and skips untouched empty EN`
  - `normalizeEditorHtml treats TipTap empty paragraphs as empty and getLocalesToSave skips empty locales`
- `artifacts/store/src/__tests__/cnt-005-users-role-filter.test.ts` (4 tests, 199 lines):
  - `refetches with role=admin and resets page to 1 when selecting Admin in the role filter` (also verifies `<select>` stays mounted and focused)
  - `refetches immediately after AddStaffModal creates a new staff member`
  - `preserves ?role=staff on initial load and keeps role in pagination links`
  - `parseUsersRoleFilter and buildUsersHref handle URL params cleanly`
- `artifacts/store/src/__tests__/cnt-006-banner-form-focus.test.ts` (2 tests, 91 lines):
  - `typing "Summer sale" into the banner title keeps focus and does not remount the input`
  - `keeps focus on subtitle, CTA text, and CTA URL inputs while typing`

### Changed
- Split our own newly added `cnt-003-004-page-editor.test.ts` (249 lines) into `cnt-003-page-editor-load.test.ts` (144 lines) and `cnt-004-page-editor-save.test.ts` (171 lines) with all 5 original assertions preserved intact.

### Deleted, renamed, moved, or weakened (pre-existing tests)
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
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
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

### `pnpm test:unit -- --maxWorkers=2`

```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CNT-Wave-1-Fix-Builder-self-0a1a7ae4
> vitest --run --project store-unit --project env-validation "--maxWorkers=2"

 ✓  store-unit  src/__tests__/cnt-003-admin-pages-route.test.ts (5 tests) 1064ms
 ✓  store-unit  src/__tests__/db-redact.test.ts (4 tests) 1424ms
 ✓  store-unit  src/__tests__/cnt-001-site-settings-upload.test.ts (6 tests) 984ms
 ✓  store-unit  src/__tests__/cnt-002-bootstrap-route.test.ts (6 tests) 651ms
 ✓  store-unit  src/__tests__/cnt-005-users-role-filter.test.ts (4 tests) 1466ms
 ✓  store-unit  src/__tests__/cnt-002-admin-setup.test.ts (4 tests) 1078ms
 ✓  store-unit  src/__tests__/cnt-006-banner-form-focus.test.ts (2 tests) 1352ms
 ✓  store-unit  src/__tests__/cnt-004-page-editor-save.test.ts (2 tests) 764ms
 ✓  store-unit  src/__tests__/cnt-003-page-editor-load.test.ts (3 tests) 456ms
 ✓  env-validation  tests/env-validation.test.ts (9 tests) 35ms

 Test Files  90 passed (90)
      Tests  886 passed (886)
   Start at  10:36:32
   Duration  111.62s (transform 3.88s, setup 0ms, collect 33.06s, tests 26.49s, environment 67.98s, prepare 39.53s)
```
