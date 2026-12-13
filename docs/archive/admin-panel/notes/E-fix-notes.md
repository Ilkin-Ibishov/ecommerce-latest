# Admin Fix Round E Notes — i18n

Branch: `claude/admin-fix-e-i18n`

## Tasks fixed

| ID | Status | Commit |
|---|---|---|
| CAT-021 | fixed | `7dd400e` |
| ORD-019 | fixed | `7dd400e` |
| STK-019 | fixed (UI); API-side literals left, see below | `7dd400e` |
| CNT-017 | fixed | `7dd400e` |
| SHL-015 | fixed | `7dd400e` |

Resolution details are in each archived task file. One code commit instead of one per task: all five edit the same three locale files and the shared test, so a per-task split would not build or pass on its own.

## Left open / not done
- `artifacts/api-server/src/routes/admin/receipts.ts` (az-only title lookup, ~line 99) and `margins.ts` ("Uncategorized"): API-side, outside these UI tasks. Recorded under `## Not fixed` in STK-019.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: English values equal the old literals where an E2E asserts them (e.g. "Last 7 days"), so `tests/e2e/admin-panel.spec.ts` needed no edits. az/ru translations are mine and have not had native review.
- Assumptions: stocktake location presets are now stored as codes; legacy free-text rows display raw.
- Not verified: Playwright component tests and E2E (need a browser/server) and the `api-integration` / `env-validation` tiers were not run locally. The CT harnesses `ConfirmHarness.tsx` and `TableHarness.tsx` were wrapped in `<I18nProvider locale="en">` so the unchanged specs' English assertions should hold; this is unrun.
- New files: `lib/admin-locale.ts`, `lib/order-status-keys.ts`, `__tests__/i18n-round-e-admin-strings.test.ts`. Locale files are already above 200 lines (dictionaries).

## Tests added
- `artifacts/store/src/__tests__/i18n-round-e-admin-strings.test.ts` (20 tests): old literals gone per task group, every `t("Admin.*")` key exists in az/ru/en, new namespaces really translated, render checks via t() (KpiCard, date ranges, ConfirmDialog, Pagination, LocaleSwitcher, validateSettings, ImagePasteTab, PickupPanel, StocktakeTypoModal/RecentLines, location labels).

## Tests deleted / renamed / moved / weakened
None deleted, skipped or renamed. Assertions moved from literal text to the key (identity-`t` mocks) or an English dictionary mock, same behaviour checked: admin-table-controls, cat-014-023-027-ui, cat-products-page, cnt-020-shl-004-error-states, cat-image-panel-auth, cnt-002-admin-setup (added `I18nProvider` to its mock), cnt-wave2b-medium, color-contrast, ord-wave2b-medium, round-d-a11y-ux, stk-wave2c-medium, stk-suppliers-stocktakes-ui.contract (mock maps one key to its English text to keep the exact-count check), plus cat-price-editing, cat-variant-manager-ui, ord-deposit-modal, ord-reservations-page (English `getT("en")` mock).

## Command output
- `pnpm run typecheck`: exit 0 (api-server and store Done).
- `pnpm test:unit -- --maxWorkers=3`: Test Files 158 passed (158), Tests 1181 passed (1181).
- `pnpm run audit:invariants`: "All invariant checks passed."
- `pnpm run docs:index`: see final run below.
- docs:index: second run clean (index regenerated, exit 0).
