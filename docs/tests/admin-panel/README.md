# Admin panel findings

Audit of the shop admin panel (`artifacts/store/src/pages/admin`, `components/admin`, `artifacts/api-server/src/routes/admin`), 2026-12-05. Six read-only sub-agents each covered one area and wrote one task file per verified finding, using [TEMPLATE.md](TEMPLATE.md). A fix flips `Status: open` to `Status: fixed` in the task file, in the same commit.

**Progress (2026-12-05): all 123 open.** How they are split into fix rounds, the rules for each round and the history so far: [FIX-PLAN.md](FIX-PLAN.md).

Prefixes: `CAT` catalog · `ORD` orders and sales · `STK` purchasing and stock · `CNT` content, settings, users · `SHL` shell and shared components · `API` admin API cross-cutting.

## Overlaps (fix once, close both)

| Root cause | Tasks |
|---|---|
| Missing columns in admin selects | API-002, STK-003 (and the hidden ORD-005/007/008/009) |
| Order cancel restock / status rules | API-004, ORD-002, ORD-003 |
| Reservation read-then-write races | API-005, ORD-005 |
| Writes report success on DB failure | API-006, SHL-004, CAT-011, CNT-007, ORD-006, ORD-012 |
| CSV formula injection | API-008, ORD-011, SHL-012 |
| Upload buffered before auth check | CNT-001, CAT-024 |
| `adminJson` returns `any` (shape mismatch) | SHL-002, STK-001, STK-002, STK-007, STK-008 |
| `useAdminList` ignores fetcher change | SHL-003, CNT-005 |
| Unbounded lists / no pagination | SHL-001, API-001, CAT-019, ORD-014, STK-011, CNT-010 |
| Lines of posted documents editable | API-003, STK-004 |
| Timestamp-based document numbers collide | ORD-009, STK-022 |

## Findings

| ID | Severity | Type | Title |
|---|---|---|---|
| [API-002](API-002-admin-routes-select-columns-the-schema-lacks.md)|critical|bug|Stocktake, reservation and receipt routes select columns that do not exist |
| [CAT-001](CAT-001-image-panel-sends-null-token.md)|critical|bug|Product image panel always sends `Bearer null` and every image call is rejected |
| [CAT-002](CAT-002-inline-and-bulk-price-edit-never-saved.md)|critical|bug|Inline price edit and bulk price update are always rejected, but the UI reports success |
| [ORD-001](ORD-001-create-deposit-calls-missing-endpoint.md)|critical|bug|New Counter Deposit cannot be created — modal loads variants from a route that does not exist |
| [ORD-002](ORD-002-order-cancel-restock-not-atomic-double-restock.md)|critical|business|Cancelling an order restocks outside a transaction, can restock twice, and writes ledger rows with no actor |
| [STK-001](STK-001-receipt-list-and-detail-read-wrong-response-shape.md)|critical|bug|Receipt list and receipt detail read a response shape the API never returns, so both pages are always empty |
| [STK-002](STK-002-new-receipt-modal-cannot-create-receipts.md)|critical|bug|New receipt modal cannot create a receipt, and on the API side half its fields are silently dropped |
| [STK-003](STK-003-stocktake-routes-select-missing-users-name-column.md)|critical|bug|Stocktake routes select a non-existent `users.name` column, so every stocktake request is refused and the variance report is empty |
| [API-003](API-003-line-routes-not-scoped-to-parent-document.md)|high|security|Receipt and stocktake line routes edit lines of posted documents |
| [API-004](API-004-order-cancel-restock-repeatable.md)|high|bug|Cancelling an order restocks every time, with no status transition rules |
| [API-005](API-005-reservation-payment-and-hold-races.md)|high|bug|Reservation payment and creation are read-then-write races (lost payments, double holds) |
| [API-006](API-006-writes-report-success-after-db-error.md)|high|defect|Admin writes answer `success: true` when the database rejected them |
| [CAT-003](CAT-003-products-list-shows-stale-products-stock.md)|high|business|Products list stock column, stock filters and stock sort read `products.stock`, which the ledger never updates |
| [CAT-004](CAT-004-inventory-stock-edit-writes-product-total-into-default-variant.md)|high|business|Inventory quick stock edit writes the product-wide total into the default variant |
| [CAT-005](CAT-005-product-delete-silently-fails-with-stock-history.md)|high|bug|Deleting a product with any stock history fails silently, while the API and UI report success |
| [CAT-006](CAT-006-product-form-save-overwrites-image-panel-changes.md)|high|defect|Saving the product edit form overwrites the images managed by the image panel |
| [CAT-007](CAT-007-product-write-routes-ignore-errors-non-atomic.md)|high|defect|Product create, update and duplicate ignore errors on every secondary write and are not atomic |
| [CAT-008](CAT-008-staff-can-create-priced-variants-with-opening-stock.md)|high|security|Staff can create variants with any price and post opening-balance stock |
| [CNT-001](CNT-001-unauthenticated-unbounded-logo-favicon-upload.md)|high|security|Logo/favicon upload buffers any-size file in memory before the admin check |
| [CNT-002](CNT-002-admin-setup-page-never-sends-bootstrap-secret.md)|high|bug|First-admin setup page can never succeed: it does not send the bootstrap secret |
| [CNT-003](CNT-003-page-editor-draft-content-loads-empty-and-is-overwritten.md)|high|bug|Page editor opens drafts with empty content; Save then wipes the stored content |
| [CNT-004](CNT-004-page-editor-saves-only-active-locale.md)|high|bug|Page editor saves only the active language tab; edits in other tabs are silently lost |
| [CNT-005](CNT-005-users-role-filter-and-refresh-never-refetch.md)|high|bug|Users page role filter does nothing, and the list does not refresh after adding staff |
| [CNT-006](CNT-006-banner-form-inputs-lose-focus-every-keystroke.md)|high|bug|Banner form text fields lose focus after every typed character |
| [ORD-003](ORD-003-order-status-has-no-transition-rules.md)|high|business|Order status accepts any-to-any transitions; un-cancelling or cancelling a delivered order corrupts stock |
| [ORD-004](ORD-004-coupon-edit-wipes-unrelated-fields.md)|high|bug|Editing a coupon silently resets its per-user limit, scope and start date |
| [ORD-005](ORD-005-reservation-payment-lost-update-and-double-submit.md)|high|business|Reservation payments and creation are unguarded read-check-write; a double click records a payment twice |
| [SHL-001](SHL-001-admin-list-pagination-matrix.md)|high|defect|Admin list pages: pagination, search, filter, sort and state matrix |
| [SHL-002](SHL-002-admin-json-contract-drift-empty-pages.md)|high|bug|Untyped `adminJson` (`Promise<any>`) lets API contract drift ship: Suppliers, Receipts and Margins render empty |
| [SHL-003](SHL-003-useadminlist-ignores-fetcher-changes.md)|high|bug|`useAdminList` never refetches when the fetcher changes: filters and post-mutation refresh do nothing |
| [SHL-004](SHL-004-silent-failures-no-error-feedback.md)|high|defect|Admin mutations and loads fail silently; UI shows success after the server refused |
| [SHL-005](SHL-005-dashboard-revenue-counts-cancelled-orders.md)|high|business|Dashboard and store-metrics revenue include cancelled and refused orders |
| [SHL-006](SHL-006-dashboard-unbounded-queries-row-cap.md)|high|performance|Dashboard and metrics aggregate in the browser over unbounded queries silently capped at 1000 rows |
| [SHL-007](SHL-007-admin-session-expiry-logout-handling.md)|high|security|Admin session is checked once; expiry, sign-out elsewhere and 401/403 are never handled |
| [STK-004](STK-004-line-routes-not-scoped-to-parent-document.md)|high|security|Receipt-line and stocktake-line edit/delete routes check the parent's status but update the line by id alone, so posted documents can be altered |
| [STK-005](STK-005-opening-count-has-no-way-to-enter-opening-costs.md)|high|business|Opening count promises opening costs but no screen can enter them, so all opening stock posts with zero cost |
| [STK-006](STK-006-draft-receipt-lines-cannot-be-edited-blocks-posting.md)|high|ux|Draft receipts cannot be edited in the UI — staff-entered lines without cost can never be posted, and drafts cannot be discarded |
| [STK-007](STK-007-suppliers-page-empty-and-contact-fields-dropped.md)|high|bug|Suppliers page is always empty, and supplier contact fields are sent to columns that do not exist |
| [API-001](API-001-list-endpoint-pagination-matrix.md)|medium|performance|Admin list endpoints are unbounded and silently truncated at 1000 rows |
| [API-007](API-007-multi-step-catalog-writes-not-atomic.md)|medium|defect|Product, category, bundle and brand writes run as separate statements |
| [API-008](API-008-orders-csv-formula-injection.md)|medium|security|Orders CSV export allows spreadsheet formula injection |
| [API-009](API-009-otp-limits-not-atomic.md)|medium|security|OTP attempt limit and send limits can be raced (admin login brute force, message pumping) |
| [API-010](API-010-admin-input-validation-gaps.md)|medium|defect|Many admin routes read raw `req.body`/`req.query` without Zod |
| [API-011](API-011-plan-quotas-bypassable.md)|medium|business|Plan quotas are bypassed by duplicate, never enforced for admins, and fail open |
| [API-012](API-012-admin-platform-gate-leaks-to-all-routes.md)|medium|defect|The admin router's platform-status gate runs for every later /api route |
| [CAT-009](CAT-009-products-category-filter-and-name-sort-are-page-local.md)|medium|bug|Products category filter and name sort run client-side on one page of results |
| [CAT-010](CAT-010-brands-list-breaks-past-first-page-and-reorder-fails.md)|medium|bug|Brands list shows an empty table past the first page or on search, and reorder fails silently with more than 30 brands |
| [CAT-011](CAT-011-catalog-mutations-ignore-failed-responses.md)|medium|ux|Catalog pages ignore failed API responses and show success |
| [CAT-012](CAT-012-category-delete-message-and-routes-unvalidated.md)|medium|business|Category delete promises to delete subcategories but promotes them to root; category routes have no validation or audit |
| [CAT-013](CAT-013-inventory-stock-cell-forbidden-for-staff.md)|medium|ux|Staff see an editable stock cell on Inventory, but every save fails with "Forbidden" |
| [CAT-014](CAT-014-variant-manager-cannot-edit-or-delete-variants.md)|medium|defect|Variant manager can only create variants; they cannot be edited, deleted or given options |
| [CAT-015](CAT-015-product-form-stock-field-silently-ignored.md)|medium|ux|Stock field on the product edit form is editable but silently ignored on save |
| [CAT-016](CAT-016-product-form-accepts-zero-price-and-inverted-sale-price.md)|medium|business|Product form saves a blank (0) price and a "was" price lower than the price, and shows raw DB errors |
| [CAT-017](CAT-017-bulk-percentage-discount-rewrites-base-price.md)|medium|business|Bulk "percentage discount" permanently lowers the base price, compounds, and allows 100%+ (free products) |
| [CAT-018](CAT-018-bundles-page-double-submit-and-irreversible-deactivate.md)|medium|ux|Bundles page allows double submit, cannot reactivate a bundle, and has no loading, empty or error state |
| [CAT-019](CAT-019-catalog-lists-lack-server-pagination-and-search.md)|medium|performance|Catalog lists fetch everything and paginate or search client-side, or not at all |
| [CAT-020](CAT-020-sku-not-searchable-in-products-and-inventory.md)|medium|ux|SKU (and non-Azerbaijani titles) cannot be searched on Products or Inventory |
| [CAT-021](CAT-021-hardcoded-strings-and-az-only-titles.md)|medium|i18n|Catalog components hard-code English or Azerbaijani UI strings and always show `az` titles |
| [CAT-022](CAT-022-catalog-a11y-unlabelled-controls-and-modals.md)|medium|a11y|Catalog pages have unnamed icon buttons, unassociated labels, and modals without dialog semantics |
| [CAT-023](CAT-023-inventory-stock-buckets-inconsistent-and-csv-uuids.md)|medium|business|Inventory stock buckets use contradictory thresholds, and the CSV exports category UUIDs |
| [CAT-025](CAT-025-duplicate-product-drops-cost-and-variant-settings.md)|medium|business|"Duplicate product" drops cost, unit, stock settings and extra variants, and fails on the second copy |
| [CNT-007](CNT-007-failed-writes-reported-as-success.md)|medium|defect|Banner, comment and store-setting writes report success when the database write failed |
| [CNT-008](CNT-008-draft-page-translations-publicly-readable.md)|medium|security|Unpublished (draft) page text is readable by anyone through the public API key |
| [CNT-009](CNT-009-any-admin-can-demote-shop-owner.md)|medium|security|Any admin can demote every other admin, including the shop owner |
| [CNT-010](CNT-010-comments-moderation-unpaginated-unbounded.md)|medium|performance|Comment moderation loads every comment at once, with no pagination, search or filter |
| [CNT-011](CNT-011-audit-filters-incomplete-and-wrong-day-boundaries.md)|medium|bug|Audit log filters: action list built from the whole table, UTC day boundaries, errors swallowed |
| [CNT-012](CNT-012-audit-log-hides-what-changed.md)|medium|business|Audit log never shows what changed; actions are shown as raw codes |
| [CNT-013](CNT-013-banner-cta-url-unvalidated-and-misrouted.md)|medium|business|Banner CTA URL is not validated; the suggested "/products" format leads to the homepage |
| [CNT-014](CNT-014-no-admin-ui-for-logo-and-favicon.md)|medium|business|The shop owner cannot set the logo or favicon: the API exists but no admin UI calls it |
| [CNT-015](CNT-015-settings-save-validation-feedback-lost.md)|medium|ux|Settings save drops validation feedback: silent no-op, discarded colours, hidden server errors |
| [CNT-016](CNT-016-new-page-slug-generation-and-retry-break.md)|medium|bug|Creating a page: slug auto-generation mangles AZ/RU titles, and a failed save cannot be retried |
| [CNT-017](CNT-017-hardcoded-english-strings-in-settings-and-content.md)|medium|i18n|Settings, page editor and shared admin controls show hardcoded English (and AZ-only titles) |
| [CNT-018](CNT-018-a11y-unlabelled-controls-and-non-modal-dialogs.md)|medium|a11y|Unlabelled form controls, icon-only buttons and non-accessible dialogs across content/settings/users |
| [ORD-006](ORD-006-coupon-mutations-ignore-errors-no-delete-confirm.md)|medium|bug|Coupon save/toggle/delete ignore server errors; deleting a used coupon fails silently and has no confirmation |
| [ORD-007](ORD-007-aged-reservations-threshold-ignored.md)|medium|bug|Aged-holds threshold selector does nothing — UI sends `threshold_days`, API reads `days` |
| [ORD-008](ORD-008-deposit-modal-wrong-price-and-stale-form.md)|medium|business|Deposit modal keeps the first variant's price after another item is picked and keeps the previous customer's data |
| [ORD-009](ORD-009-reservation-number-collisions.md)|medium|bug|Reservation numbers are the last 6 digits of a millisecond timestamp and will collide |
| [ORD-010](ORD-010-counter-receipt-discount-subtracted-twice.md)|medium|business|Counter receipts print net line totals and then subtract the discount again |
| [ORD-011](ORD-011-orders-csv-formula-injection.md)|medium|security|Orders CSV export is open to spreadsheet formula injection and breaks columns on unquoted phone values |
| [ORD-012](ORD-012-order-detail-actions-report-success-on-failure.md)|medium|bug|Order detail shows "Saved" for notes that were not saved and treats load errors as "not found" |
| [ORD-013](ORD-013-orders-list-search-filter-export-gaps.md)|medium|ux|Orders list search breaks on commas/parentheses, errors render as "no orders", no date filter, export ignores search and fails silently |
| [ORD-014](ORD-014-no-pagination-on-coupons-reservations-counter-sales.md)|medium|performance|Coupons, reservations and counter sales have no pagination; reservations fetch the whole table, counter sales hide everything past 200 |
| [ORD-015](ORD-015-coupon-value-and-expiry-validation.md)|medium|business|Coupons accept percentages over 100 and expire at the start of the chosen day |
| [ORD-018](ORD-018-counter-sales-list-ux.md)|medium|ux|Counter sales list voids via window.prompt, has no loading/empty/error states, and allows double submit |
| [ORD-019](ORD-019-hardcoded-strings-in-reservations-and-counter.md)|medium|i18n|Reservations and parts of the counter bypass t(): English and Azerbaijani strings are hardcoded |
| [SHL-008](SHL-008-admin-list-url-state-page-clamp.md)|medium|bug|Admin list URL state: out-of-range pages, search state desync, filters not in the URL |
| [SHL-009](SHL-009-dashboard-date-range-math-and-race.md)|medium|bug|Dashboard date ranges: chart shows an extra (future) day, "This month" compared with a full month, stale responses overwrite newer ones |
| [SHL-010](SHL-010-dashboard-low-stock-two-definitions.md)|medium|business|Dashboard low-stock card and low-stock list use different sources and thresholds |
| [SHL-011](SHL-011-datatable-no-loading-or-error-state.md)|medium|ux|Shared `DataTable` renders no loading or error state and mislabels every header as sortable |
| [SHL-012](SHL-012-csv-export-formula-injection-and-encoding.md)|medium|security|`CSVExportButton` allows spreadsheet formula injection and garbles non-Latin text in Excel |
| [SHL-013](SHL-013-shared-table-controls-keyboard-labels.md)|medium|a11y|Sort headers are mouse-only and the shared search box has no accessible name |
| [SHL-014](SHL-014-admin-shell-navigation-a11y.md)|medium|a11y|Admin shell: hidden mobile menu stays in the tab order; nav has no current-page or landmark labels |
| [STK-008](STK-008-margin-contributors-wrong-fields-and-overlapping-lists.md)|medium|business|Margin report contributor tables read fields the API does not send, list the same products as best and worst, and hide the full breakdown |
| [STK-009](STK-009-margin-report-dates-use-utc-not-shop-time.md)|medium|business|Margin report day boundaries are UTC, not the shop's local day |
| [STK-010](STK-010-errors-shown-as-empty-state-and-margin-fetch-race.md)|medium|ux|Load failures are shown as "nothing found", and the margin report can display data for the wrong filter |
| [STK-011](STK-011-no-pagination-search-or-sort-unbounded-fetches.md)|medium|performance|No page in purchasing & stock paginates, searches server-side or sorts; the APIs return every row ever written |
| [STK-012](STK-012-supplier-hard-delete-erases-receipt-history.md)|medium|business|Deleting a supplier hard-deletes it and blanks the supplier on every posted receipt |
| [STK-013](STK-013-count-entry-double-submit-and-recount-loses-count.md)|medium|bug|Stocktake counting can record the same count twice, and "Recount" deletes the existing count before a new one exists |
| [STK-014](STK-014-count-page-shows-other-counters-lines-and-quantities.md)|medium|business|"Your Recent Counts" shows every counter's lines and quantities, with edit buttons that staff are not allowed to use |
| [STK-015](STK-015-stocktake-owner-endpoints-unvalidated-and-unaudited.md)|medium|defect|Stocktake resolve / opening-cost / discard endpoints do not check the stocktake's state or their input, and stock-affecting edits are not audited |
| [STK-016](STK-016-receipt-scanner-reuses-previous-unit-cost.md)|medium|business|Receipt scanner keeps the last unit cost and quantity, so the next scanned product is booked at the previous product's cost |
| [STK-019](STK-019-hardcoded-english-strings-in-stocktake-and-receipt-ui.md)|medium|i18n|Stocktake counting, variance review and several receipt/supplier/margin strings are hardcoded English |
| [STK-020](STK-020-hand-rolled-modals-and-icon-buttons-not-accessible.md)|medium|a11y|Hand-rolled modals have no dialog semantics, Escape or focus handling; icon-only buttons and form fields have no accessible names |
| [API-013](API-013-admin-error-handling-leaks-and-wrong-codes.md)|low|defect|Admin routes return raw Postgres errors, 500 for bad input, and no 404 for missing ids |
| [API-014](API-014-openapi-spec-drift.md)|low|design|OpenAPI spec covers half the admin API and disagrees with what it does cover |
| [CAT-024](CAT-024-image-upload-parses-multipart-before-auth.md)|low|security|Product image upload route buffers the multipart body before checking admin auth |
| [CAT-026](CAT-026-brand-form-shows-wrong-error-messages.md)|low|ux|Brand form shows "Brand name already exists" for an empty name and "Invalid logo URL" for network errors |
| [CAT-027](CAT-027-product-brand-is-free-text-unlinked-to-brands.md)|low|design|Product brand is free text, unrelated to the Brands list the admin manages |
| [CAT-028](CAT-028-categories-list-random-order-and-missing-fragment-key.md)|low|bug|Categories list is ordered by random UUID, and the row fragments have no React key |
| [CAT-029](CAT-029-product-form-no-unsaved-changes-guard.md)|low|ux|Product form has no unsaved-changes guard |
| [CNT-019](CNT-019-no-unsaved-changes-guard.md)|low|ux|No unsaved-changes guard on Settings, Page editor and the Banner form |
| [CNT-020](CNT-020-load-failures-shown-as-empty-lists.md)|low|ux|Load failures are shown as "no data" on Users, Audit, Banners and Comments |
| [CNT-021](CNT-021-page-content-limit-unreachable.md)|low|defect|Page content "500 KB" limit is unreachable: the JSON body limit is 100 KB |
| [ORD-016](ORD-016-cancel-does-not-release-coupon-usage.md)|low|business|Cancelling an order does not give back its coupon use |
| [ORD-017](ORD-017-notification-retry-duplicates-messages.md)|low|bug|Notification "Retry" creates a new message each click and leaves the failed one retryable |
| [ORD-020](ORD-020-a11y-unlabelled-controls-and-custom-modal.md)|low|a11y|Icon-only buttons without names, unassociated labels, and a hand-rolled payment modal without dialog semantics |
| [SHL-015](SHL-015-admin-hardcoded-strings-and-locale.md)|low|i18n|Shell, dashboard and shared admin components show hardcoded English, raw enum names and browser-locale dates |
| [SHL-016](SHL-016-role-resolved-many-times-per-page.md)|low|design|The user's role is fetched separately by the layout, a hook and individual pages |
| [SHL-017](SHL-017-otp-verify-recovery-limited-to-1000-users.md)|low|bug|OTP sign-in recovery path only searches the first 1000 auth users |
| [STK-017](STK-017-variance-report-coverage-and-labels-wrong.md)|low|business|Variance report counts non-countable variants as "uncounted", and shows untranslated titles and UTC times |
| [STK-018](STK-018-reorder-page-endless-loading-for-staff.md)|low|ux|Reorder page shows an endless loading skeleton to staff |
| [STK-021](STK-021-native-dialogs-and-unconfirmed-line-delete.md)|low|ux|Receipt line delete has no confirmation or in-flight guard; irreversible actions use browser confirm/prompt/alert instead of ConfirmDialog |
| [STK-022](STK-022-stocktake-number-from-six-timestamp-digits.md)|low|defect|Stocktake numbers are the last six digits of a millisecond timestamp and can collide with the unique constraint |
