# STK-008: Margin report contributor tables read fields the API does not send, list the same products as best and worst, and hide the full breakdown

Status: fixed
Severity: medium
Type: business
Area: Margin report (MarginReportPage, MarginContributorsTable)
Files: artifacts/store/src/components/admin/MarginContributorsTable.tsx:4, artifacts/store/src/components/admin/MarginContributorsTable.tsx:52, artifacts/store/src/components/admin/MarginContributorsTable.tsx:57, artifacts/api-server/src/routes/admin/margins.ts:93, artifacts/api-server/src/routes/admin/margins.ts:111, artifacts/store/src/pages/admin/MarginReportPage.tsx:46

## Problem
`MarginContributor` expects `variant_id` and `category`, but `top_contributors`/`bottom_contributors` items carry `id` and
no category. Rows get `key={undefined}` and the Category column is always "—". Best and worst lists are both cut from the
same variant list, so with ten or fewer sold variants the same products appear in both tables. The API also returns the
full `variants` list and a `categories` breakdown, which the page never shows — the owner only ever sees ten rows.

## Evidence
- Client type: `variant_id: string; ... category: string | null;` (MarginContributorsTable.tsx:4, 7); used at `key={c.variant_id}` (line 52) and `{c.category ?? "—"}` (line 57).
- API shape: `top_contributors: bestContributors.map((b) => ({ id: b.variant_id, title: ..., sku, margin, ... }))` (margins.ts:111-121) — no `variant_id`, no `category`.
- Overlap: `bestContributors = sortedByMarginDesc.slice(0, 5)`; `worstContributors = [...variants].sort((a, b) => a.gross_margin - b.gross_margin).slice(0, 5)` (margins.ts:93-95). With 3 variants both lists hold the same 3.
- Title already has the SKU appended (`b.product_title + (b.sku ? \` (${b.sku})\` : "")`, margins.ts:113) and the table shows SKU again in its own column.
- Page keeps only `data.kpis`, `data.top_contributors`, `data.bottom_contributors` (MarginReportPage.tsx:46-48); `variants` and `categories` are discarded.

## Impact
The owner cannot tell which category a product belongs to, sees a profitable product listed as a "worst contributor" in a
small shop, and has no way to look at the margin of any product outside the top/bottom five.

## Fix
Make the API send `variant_id` and `category_name` in contributor rows (or map them in the page) and stop appending the SKU
to the title. Build the worst list from variants not already in the best list (or from variants with negative margin
only). Show the full `variants` list in a sortable, paginated table (client-side over the API response is fine at this
volume) and the `categories` breakdown.

## Acceptance
- Contributor rows render a category and have stable keys (no React key warning).
- With fewer than ten sold variants no variant appears in both tables.
- Every sold variant of the period can be found on the page, sortable by margin and margin %.

## Resolution
- Updated `MarginKpis.tsx`, `MarginContributorsTable.tsx`, and `MarginReportPage.tsx` to read the exact fields returned by `artifacts/api-server/src/routes/admin/margins.ts` (`total_revenue`, `total_cogs`, `total_gross_margin`, `total_margin_percent`, `total_units_sold`, `total_unpriced_units`, `best_contributors`, `worst_contributors`, `variants`, `categories`, and `variant_id`, `product_title`, `category_name`, `gross_margin`).
- Partitioned best and worst contributor lists in `parseMarginReportResponse` so top (non-negative margin) and bottom lists are strictly disjoint even when fewer than ten variants exist.
- Added the `categories` breakdown table and a sortable, paginated full `variants` breakdown table on `MarginReportPage.tsx`.
- Surfaced load errors via an alert banner with retry instead of rendering the empty state.
