# Admin panel findings — open

These are the open findings from the 2026-12-05 audit of the shop admin panel. When a fix lands, set `Status: fixed`, add `## Resolution`, `git mv` the file to `docs/archive/admin-panel/` and delete its row here, all in the same commit. `pnpm run docs:index` fails if a task here is not open or the table does not match the files.

**56 open** (2026-12-06). 67 fixed: 66 in waves 1–2C (#62, #64, #65, #66) and API-002, closed after a code check on 2026-12-06. They are archived with the fix notes and the round rules (`docs/archive/admin-panel/FIX-PLAN.md`). A task with `## Progress` is partly done, so read that section first.

Prefixes: `CAT` catalog · `ORD` orders and sales · `STK` purchasing and stock · `CNT` content, settings, users · `SHL` shell and shared components · `API` admin API cross-cutting. File template: [TEMPLATE.md](TEMPLATE.md).

Group these in one round: pagination (`API-001`, `SHL-001`, `CAT-019`, `ORD-014`, `STK-011`, `CNT-010`) · i18n, which touches the same locale files (`CAT-021`, `ORD-019`, `STK-019`, `CNT-017`, `SHL-015`) · `API-014` (OpenAPI drift) goes last.

| ID | Severity | Type | Title |
|---|---|---|---|
| [API-006](API-006-writes-report-success-after-db-error.md) | high | defect | Admin writes answer `success: true` when the database rejected them |
| [SHL-001](SHL-001-admin-list-pagination-matrix.md) | high | defect | Admin list pages: pagination, search, filter, sort and state matrix |
| [SHL-004](SHL-004-silent-failures-no-error-feedback.md) | high | defect | Admin mutations and loads fail silently; UI shows success after the server refused |
| [API-001](API-001-list-endpoint-pagination-matrix.md) | medium | performance | Admin list endpoints are unbounded and silently truncated at 1000 rows |
| [API-007](API-007-multi-step-catalog-writes-not-atomic.md) | medium | defect | Product, category, bundle and brand writes run as separate statements |
| [API-009](API-009-otp-limits-not-atomic.md) | medium | security | OTP attempt limit and send limits can be raced (admin login brute force, message pumping) |
| [API-010](API-010-admin-input-validation-gaps.md) | medium | defect | Many admin routes read raw `req.body`/`req.query` without Zod |
| [API-011](API-011-plan-quotas-bypassable.md) | medium | business | Plan quotas are bypassed by duplicate, never enforced for admins, and fail open |
| [CAT-009](CAT-009-products-category-filter-and-name-sort-are-page-local.md) | medium | bug | Products category filter and name sort run client-side on one page of results |
| [CAT-010](CAT-010-brands-list-breaks-past-first-page-and-reorder-fails.md) | medium | bug | Brands list shows an empty table past the first page or on search, and reorder fails silently with more than 30 brands |
| [CAT-012](CAT-012-category-delete-message-and-routes-unvalidated.md) | medium | business | Category delete promises to delete subcategories but promotes them to root; category routes have no validation or audit |
| [CAT-014](CAT-014-variant-manager-cannot-edit-or-delete-variants.md) | medium | defect | Variant manager can only create variants; they cannot be edited, deleted or given options |
| [CAT-018](CAT-018-bundles-page-double-submit-and-irreversible-deactivate.md) | medium | ux | Bundles page allows double submit, cannot reactivate a bundle, and has no loading, empty or error state |
| [CAT-019](CAT-019-catalog-lists-lack-server-pagination-and-search.md) | medium | performance | Catalog lists fetch everything and paginate or search client-side, or not at all |
| [CAT-020](CAT-020-sku-not-searchable-in-products-and-inventory.md) | medium | ux | SKU (and non-Azerbaijani titles) cannot be searched on Products or Inventory |
| [CAT-021](CAT-021-hardcoded-strings-and-az-only-titles.md) | medium | i18n | Catalog components hard-code English or Azerbaijani UI strings and always show `az` titles |
| [CAT-022](CAT-022-catalog-a11y-unlabelled-controls-and-modals.md) | medium | a11y | Catalog pages have unnamed icon buttons, unassociated labels, and modals without dialog semantics |
| [CAT-023](CAT-023-inventory-stock-buckets-inconsistent-and-csv-uuids.md) | medium | business | Inventory stock buckets use contradictory thresholds, and the CSV exports category UUIDs |
| [CAT-025](CAT-025-duplicate-product-drops-cost-and-variant-settings.md) | medium | business | "Duplicate product" drops cost, unit, stock settings and extra variants, and fails on the second copy |
| [CNT-008](CNT-008-draft-page-translations-publicly-readable.md) | medium | security | Unpublished (draft) page text is readable by anyone through the public API key |
| [CNT-009](CNT-009-any-admin-can-demote-shop-owner.md) | medium | security | Any admin can demote every other admin, including the shop owner |
| [CNT-010](CNT-010-comments-moderation-unpaginated-unbounded.md) | medium | performance | Comment moderation loads every comment at once, with no pagination, search or filter |
| [CNT-012](CNT-012-audit-log-hides-what-changed.md) | medium | business | Audit log never shows what changed; actions are shown as raw codes |
| [CNT-014](CNT-014-no-admin-ui-for-logo-and-favicon.md) | medium | business | The shop owner cannot set the logo or favicon: the API exists but no admin UI calls it |
| [CNT-017](CNT-017-hardcoded-english-strings-in-settings-and-content.md) | medium | i18n | Settings, page editor and shared admin controls show hardcoded English (and AZ-only titles) |
| [CNT-018](CNT-018-a11y-unlabelled-controls-and-non-modal-dialogs.md) | medium | a11y | Unlabelled form controls, icon-only buttons and non-accessible dialogs across content/settings/users |
| [ORD-013](ORD-013-orders-list-search-filter-export-gaps.md) | medium | ux | Orders list search breaks on commas/parentheses, errors render as "no orders", no date filter, export ignores search and fails silently |
| [ORD-014](ORD-014-no-pagination-on-coupons-reservations-counter-sales.md) | medium | performance | Coupons, reservations and counter sales have no pagination; reservations fetch the whole table, counter sales hide everything past 200 |
| [ORD-019](ORD-019-hardcoded-strings-in-reservations-and-counter.md) | medium | i18n | Reservations and parts of the counter bypass t(): English and Azerbaijani strings are hardcoded |
| [SHL-010](SHL-010-dashboard-low-stock-two-definitions.md) | medium | business | Dashboard low-stock card and low-stock list use different sources and thresholds |
| [SHL-013](SHL-013-shared-table-controls-keyboard-labels.md) | medium | a11y | Sort headers are mouse-only and the shared search box has no accessible name |
| [SHL-014](SHL-014-admin-shell-navigation-a11y.md) | medium | a11y | Admin shell: hidden mobile menu stays in the tab order; nav has no current-page or landmark labels |
| [STK-011](STK-011-no-pagination-search-or-sort-unbounded-fetches.md) | medium | performance | No page in purchasing & stock paginates, searches server-side or sorts; the APIs return every row ever written |
| [STK-012](STK-012-supplier-hard-delete-erases-receipt-history.md) | medium | business | Deleting a supplier hard-deletes it and blanks the supplier on every posted receipt |
| [STK-015](STK-015-stocktake-owner-endpoints-unvalidated-and-unaudited.md) | medium | defect | Stocktake resolve / opening-cost / discard endpoints do not check the stocktake's state or their input, and stock-affecting edits are not audited |
| [STK-019](STK-019-hardcoded-english-strings-in-stocktake-and-receipt-ui.md) | medium | i18n | Stocktake counting, variance review and several receipt/supplier/margin strings are hardcoded English |
| [STK-020](STK-020-hand-rolled-modals-and-icon-buttons-not-accessible.md) | medium | a11y | Hand-rolled modals have no dialog semantics, Escape or focus handling; icon-only buttons and form fields have no accessible names |
| [API-014](API-014-openapi-spec-drift.md) | low | design | OpenAPI spec covers half the admin API and disagrees with what it does cover |
| [CAT-024](CAT-024-image-upload-parses-multipart-before-auth.md) | low | security | Product image upload route buffers the multipart body before checking admin auth |
| [CAT-026](CAT-026-brand-form-shows-wrong-error-messages.md) | low | ux | Brand form shows "Brand name already exists" for an empty name and "Invalid logo URL" for network errors |
| [CAT-027](CAT-027-product-brand-is-free-text-unlinked-to-brands.md) | low | design | Product brand is free text, unrelated to the Brands list the admin manages |
| [CAT-028](CAT-028-categories-list-random-order-and-missing-fragment-key.md) | low | bug | Categories list is ordered by random UUID, and the row fragments have no React key |
| [CAT-029](CAT-029-product-form-no-unsaved-changes-guard.md) | low | ux | Product form has no unsaved-changes guard |
| [CNT-019](CNT-019-no-unsaved-changes-guard.md) | low | ux | No unsaved-changes guard on Settings, Page editor and the Banner form |
| [CNT-020](CNT-020-load-failures-shown-as-empty-lists.md) | low | ux | Load failures are shown as "no data" on Users, Audit, Banners and Comments |
| [CNT-021](CNT-021-page-content-limit-unreachable.md) | low | defect | Page content "500 KB" limit is unreachable: the JSON body limit is 100 KB |
| [ORD-016](ORD-016-cancel-does-not-release-coupon-usage.md) | low | business | Cancelling an order does not give back its coupon use |
| [ORD-017](ORD-017-notification-retry-duplicates-messages.md) | low | bug | Notification "Retry" creates a new message each click and leaves the failed one retryable |
| [ORD-020](ORD-020-a11y-unlabelled-controls-and-custom-modal.md) | low | a11y | Icon-only buttons without names, unassociated labels, and a hand-rolled payment modal without dialog semantics |
| [SHL-015](SHL-015-admin-hardcoded-strings-and-locale.md) | low | i18n | Shell, dashboard and shared admin components show hardcoded English, raw enum names and browser-locale dates |
| [SHL-016](SHL-016-role-resolved-many-times-per-page.md) | low | design | The user's role is fetched separately by the layout, a hook and individual pages |
| [SHL-017](SHL-017-otp-verify-recovery-limited-to-1000-users.md) | low | bug | OTP sign-in recovery path only searches the first 1000 auth users |
| [STK-017](STK-017-variance-report-coverage-and-labels-wrong.md) | low | business | Variance report counts non-countable variants as "uncounted", and shows untranslated titles and UTC times |
| [STK-018](STK-018-reorder-page-endless-loading-for-staff.md) | low | ux | Reorder page shows an endless loading skeleton to staff |
| [STK-021](STK-021-native-dialogs-and-unconfirmed-line-delete.md) | low | ux | Receipt line delete has no confirmation or in-flight guard; irreversible actions use browser confirm/prompt/alert instead of ConfirmDialog |
| [STK-022](STK-022-stocktake-number-from-six-timestamp-digits.md) | low | defect | Stocktake numbers are the last six digits of a millisecond timestamp and can collide with the unique constraint |
