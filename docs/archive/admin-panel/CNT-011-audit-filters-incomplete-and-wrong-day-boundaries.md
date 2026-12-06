# CNT-011: Audit log filters: action list built from the whole table, UTC day boundaries, errors swallowed

Status: fixed
Severity: medium
Type: bug
Area: Audit log (`/admin/audit`)
Files: artifacts/store/src/pages/admin/AuditPage.tsx:191-201, artifacts/store/src/pages/admin/AuditPage.tsx:109-116, artifacts/store/src/pages/admin/AuditPage.tsx:177, artifacts/store/src/pages/admin/AuditPage.tsx:187-189

## Problem
1. The "action" dropdown is filled by `select("action")` over the **entire** `audit_log`, with no
   limit, then de-duplicated in the browser. Every write in the app adds a row, so this download grows
   without bound. Past PostgREST's max-rows it is silently truncated to the newest rows, and older
   action types disappear from the filter.
2. Date filters compare `created_at` (timestamptz) with bare dates: `gte(dateFrom)` and
   `lte(dateTo + "T23:59:59")`. These are read in the database session time zone, not the admin's
   local day, and `lte …23:59:59` drops events in the last second (fractional seconds).
3. The fetcher discards `error` (`const { data, count } = await query`), so a failed query renders
   as "no entries".
4. Filters live only in component state: the pagination links (`/admin/audit?page=N`) and a reload
   drop them.

## Evidence
```ts
// AuditPage.tsx:195-200
supabase.from("audit_log").select("action").then(({ data }) => {
  const distinct = [...new Set((data ?? []).map((r) => r.action))].sort() as string[]; ... });
// AuditPage.tsx:109-116
if (dateFrom) query = query.gte("created_at", dateFrom);
if (dateTo) query = query.lte("created_at", dateTo + "T23:59:59");
const { data, count } = await query.range(...);
```
(Assumed: the database session time zone is UTC, Supabase's default. A Baku shop is UTC+4, so a
"from 5 Dec" filter misses that day's 00:00–04:00 local events and includes the previous evening's.)

## Impact
The owner investigating an incident gets an incomplete action list and the wrong day's events. A
query error looks like "nothing happened".

## Fix
Build the action list from a fixed list of known action codes (they are string literals in the API
`writeAudit` calls), or from a distinct query on the server. Convert the date inputs to local-midnight
ISO timestamps in the browser (`new Date(dateFrom + "T00:00")`) and use `lt` with the next day for the
upper bound. Throw on `error` in the fetcher. Keep `action/from/to` in the query string.

## Acceptance
- The action dropdown loads without fetching every audit row.
- An event at 01:00 local time on day D appears for the filter From=D, To=D.
- A failed audit query shows an error, not the empty state.

## Resolution
- **Commit:** `880170b`
- **Changes:**
  - Replaced the unbounded `supabase.from("audit_log").select("action")` scan in `artifacts/store/src/pages/admin/AuditPage.tsx` with the static curated `KNOWN_AUDIT_ACTIONS` list.
  - Added `toLocalStartOfDayIso` (`00:00:00.000` local) and `toLocalEndOfDayIso` (`23:59:59.999` local) and used them for `gte`/`lte` bounds on `created_at`.
  - Synced `action`, `from`, and `to` filters with URL query parameters via `parseAuditFilters` and `buildAuditHref` so pagination and reloads preserve filters.
  - Threw on Supabase query `error` inside `fetcher` and rendered a visible `role="alert"` banner with Retry in `AdminAuditPage` instead of swallowing failures as an empty list.
- **Tests:** `artifacts/store/src/__tests__/cnt-wave2b-medium.test.ts` (CNT-011 curated action list, single-query fetch, local day ISO boundaries, and error alert rendering).
