# Admin panel findings — open

These are the open findings from the 2026-12-05 audit of the shop admin panel. When a fix lands, set `Status: fixed`, add `## Resolution`, `git mv` the file to `docs/archive/admin-panel/` and delete its row here, all in the same commit. `pnpm run docs:index` fails if a task here is not open or the table does not match the files.

**24 open** (2026-12-06). 99 fixed: 66 in waves 1–2C (#62, #64, #65, #66), API-002 (2026-12-06), 11 in Round B (`API-001`, `CAT-009`, `CAT-010`, `CAT-019`, `CAT-020`, `CAT-028`, `CNT-010`, `ORD-013`, `ORD-014`, `SHL-001`, `STK-011`), 11 in Round A (`API-006`, `API-010`, `API-011`, `CAT-012`, `CAT-024`, `CAT-026`, `CNT-008`, `CNT-009`, `CNT-020`, `SHL-004`, `STK-015`), and 10 in Round D (`SHL-013`, `SHL-014`, `CAT-022`, `ORD-020`, `STK-020`, `STK-021`, `CNT-018`, `CAT-018`, `CAT-029`, `CNT-019`). They are archived with the fix notes and the round rules (`docs/archive/admin-panel/FIX-PLAN.md`). A task with `## Progress` is partly done, so read that section first.

Prefixes: `CAT` catalog · `ORD` orders and sales · `STK` purchasing and stock · `CNT` content, settings, users · `SHL` shell and shared components · `API` admin API cross-cutting. File template: [TEMPLATE.md](TEMPLATE.md).

Group these in one round: i18n, which touches the same locale files (`CAT-021`, `ORD-019`, `STK-019`, `CNT-017`, `SHL-015`) · `API-014` (OpenAPI drift) goes last.

| ID | Severity | Type | Title |
|---|---|---|---|
| [API-007](API-007-multi-step-catalog-writes-not-atomic.md) | medium | defect | Product, category, bundle and brand writes run as separate statements |
| [API-009](API-009-otp-limits-not-atomic.md) | medium | security | OTP attempt limit and send limits can be raced (admin login brute force, message pumping) |
| [CAT-014](CAT-014-variant-manager-cannot-edit-or-delete-variants.md) | medium | defect | Variant manager can only create variants; they cannot be edited, deleted or given options |
| [CAT-021](CAT-021-hardcoded-strings-and-az-only-titles.md) | medium | i18n | Catalog components hard-code English or Azerbaijani UI strings and always show `az` titles |
| [CAT-023](CAT-023-inventory-stock-buckets-inconsistent-and-csv-uuids.md) | medium | business | Inventory stock buckets use contradictory thresholds, and the CSV exports category UUIDs |
| [CAT-025](CAT-025-duplicate-product-drops-cost-and-variant-settings.md) | medium | business | "Duplicate product" drops cost, unit, stock settings and extra variants, and fails on the second copy |
| [CNT-012](CNT-012-audit-log-hides-what-changed.md) | medium | business | Audit log never shows what changed; actions are shown as raw codes |
| [CNT-014](CNT-014-no-admin-ui-for-logo-and-favicon.md) | medium | business | The shop owner cannot set the logo or favicon: the API exists but no admin UI calls it |
| [CNT-017](CNT-017-hardcoded-english-strings-in-settings-and-content.md) | medium | i18n | Settings, page editor and shared admin controls show hardcoded English (and AZ-only titles) |
| [ORD-019](ORD-019-hardcoded-strings-in-reservations-and-counter.md) | medium | i18n | Reservations and parts of the counter bypass t(): English and Azerbaijani strings are hardcoded |
| [SHL-010](SHL-010-dashboard-low-stock-two-definitions.md) | medium | business | Dashboard low-stock card and low-stock list use different sources and thresholds |
| [STK-012](STK-012-supplier-hard-delete-erases-receipt-history.md) | medium | business | Deleting a supplier hard-deletes it and blanks the supplier on every posted receipt |
| [STK-019](STK-019-hardcoded-english-strings-in-stocktake-and-receipt-ui.md) | medium | i18n | Stocktake counting, variance review and several receipt/supplier/margin strings are hardcoded English |
| [API-014](API-014-openapi-spec-drift.md) | low | design | OpenAPI spec covers half the admin API and disagrees with what it does cover |
| [CAT-027](CAT-027-product-brand-is-free-text-unlinked-to-brands.md) | low | design | Product brand is free text, unrelated to the Brands list the admin manages |
| [CNT-021](CNT-021-page-content-limit-unreachable.md) | low | defect | Page content "500 KB" limit is unreachable: the JSON body limit is 100 KB |
| [ORD-016](ORD-016-cancel-does-not-release-coupon-usage.md) | low | business | Cancelling an order does not give back its coupon use |
| [ORD-017](ORD-017-notification-retry-duplicates-messages.md) | low | bug | Notification "Retry" creates a new message each click and leaves the failed one retryable |
| [SHL-015](SHL-015-admin-hardcoded-strings-and-locale.md) | low | i18n | Shell, dashboard and shared admin components show hardcoded English, raw enum names and browser-locale dates |
| [SHL-016](SHL-016-role-resolved-many-times-per-page.md) | low | design | The user's role is fetched separately by the layout, a hook and individual pages |
| [SHL-017](SHL-017-otp-verify-recovery-limited-to-1000-users.md) | low | bug | OTP sign-in recovery path only searches the first 1000 auth users |
| [STK-017](STK-017-variance-report-coverage-and-labels-wrong.md) | low | business | Variance report counts non-countable variants as "uncounted", and shows untranslated titles and UTC times |
| [STK-018](STK-018-reorder-page-endless-loading-for-staff.md) | low | ux | Reorder page shows an endless loading skeleton to staff |
| [STK-022](STK-022-stocktake-number-from-six-timestamp-digits.md) | low | defect | Stocktake numbers are the last six digits of a millisecond timestamp and can collide with the unique constraint |
