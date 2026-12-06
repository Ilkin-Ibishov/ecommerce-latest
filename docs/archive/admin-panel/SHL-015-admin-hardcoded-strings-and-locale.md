# SHL-015: Shell, dashboard and shared admin components show hardcoded English, raw enum names and browser-locale dates

Status: fixed
Severity: low
Type: i18n
Area: Dashboard, KpiCard, date presets, AdminLayout, AdminSetupPage, shared components
Files: artifacts/store/src/lib/dashboard-date-range.ts:20-37, artifacts/store/src/components/admin/dashboard/KpiCard.tsx:45, artifacts/store/src/pages/admin/DashboardPage.tsx:201, artifacts/store/src/pages/admin/DashboardPage.tsx:251, artifacts/store/src/pages/admin/DashboardPage.tsx:265, artifacts/store/src/pages/admin/DashboardPage.tsx:465-466, artifacts/store/src/pages/admin/DashboardPage.tsx:500, artifacts/store/src/pages/admin/DashboardPage.tsx:623-627, artifacts/store/src/App.tsx:274, artifacts/store/src/lib/i18n/context.tsx:9-12, artifacts/store/src/pages/admin/AdminLayout.tsx:101

## Problem
`artifacts/store/AGENTS.md` requires every visible string to go through `t()`. The admin shell and
dashboard do not, and they ignore the admin's chosen locale for data and dates.

## Evidence
- Date preset labels `"Last 7 days"`, `"Last 30 days"`, `"Last 90 days"`, `"This month"`
  (`dashboard-date-range.ts:20,25,30,37`) are rendered in three dashboard headings
  (`DashboardPage.tsx:318, 441, 476, 527`).
- `KpiCard.tsx:45` — `vs prior period` on every KPI card.
- `DashboardPage.tsx:500` tooltip `"Revenue"`; `:265` fallback `"Other"`; `:201` `"Unknown"`.
- Order statuses rendered as `status.replace(/_/g, " ")` (`:465-466`, `:623`) although
  `Admin.Orders.status*` keys exist (used by `OrdersPage.tsx:27-35`).
- Product and category titles forced to `"az"` (`:201`, `:251`) regardless of admin locale.
- `:627` — `new Date(...).toLocaleDateString()` uses the browser locale, not the admin locale.
- `App.tsx:274` — `/admin/setup` renders outside `AdminLayout`'s `I18nProvider`, so it falls back
  to the default context locale `"az"` (`context.tsx:9-12`) while the admin default is `"en"`
  (`AdminLayout.tsx:17`).
- `AdminLayout.tsx:101` — store name fallback `"Store"`.
- Same pattern spread across pages (owned by page audits): e.g. `PagesPage.tsx:47,81` toast
  title `"Error"`, `ReorderPage.tsx:39` `"Failed to load"`, `StocktakeVariancePage.tsx:67`
  `"Loading variance review…"`, `BundlesPage.tsx:62,83,89` hardcoded Azerbaijani; a crude grep
  finds ~50 JSX text literals under `pages/admin` and `components/admin`.
- Shared-component strings are covered in CNT-017 (ConfirmDialog, Pagination, LocaleSwitcher), SHL-013 and SHL-014.

## Impact
An az/ru-speaking cashier or owner sees mixed English labels and raw `refused at delivery`;
dashboards show product names in a language other than the one selected.

## Fix
Add `Admin.Dashboard.preset*Label`, `Admin.Dashboard.vsPrior`, `Admin.Dashboard.other/unknown`
keys to all three dictionaries (skill `locale-key-add`); have `getDateRange` return a label key;
reuse `Admin.Orders.status*`; pass `locale` from `useI18n()` to `getTranslatedField` and
`toLocaleDateString`; wrap `/admin/setup` in the admin `I18nProvider` with `getStoredLocale()`.

## Acceptance
- Switching the admin locale to `ru` leaves no English text on `/admin`.
- `i18n-consistency` test passes with the new keys.

## Resolution
Dashboard (range labels via `labelKey`, status labels, tooltip, KPI "vs prior"), AdminLayout store-name fallback and AdminSetupPage (own `I18nProvider` from `getStoredLocale()`) use keys; dates use the admin locale instead of the browser locale. New `lib/admin-locale.ts` and `lib/order-status-keys.ts`.

Commit `7dd400e`. Test: `i18n-round-e-admin-strings.test.ts` (offline Vitest).
