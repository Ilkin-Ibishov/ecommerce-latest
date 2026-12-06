# CAT-010: Brands list shows an empty table past the first page or on search, and reorder fails silently with more than 30 brands

Status: fixed
Severity: medium
Type: bug
Area: Admin > Brands
Files: artifacts/store/src/pages/admin/BrandsPage.tsx:86, artifacts/store/src/pages/admin/BrandsPage.tsx:111, artifacts/store/src/pages/admin/BrandsPage.tsx:129, artifacts/store/src/pages/admin/BrandsPage.tsx:157, artifacts/store/src/pages/admin/BrandsPage.tsx:103, artifacts/api-server/src/routes/admin/brands-management.ts:115

## Problem
The page renders `displayRows`, which maps the local `reorderIds` onto the current `rows`. `reorderIds` is initialised only once, from the first page, and is reset only when `refreshKey` changes. On page 2, or for a search whose matches are not on page 1, every id misses, so the table is empty. Reorder sends only the ids of the visible page, but the API requires every brand id, so with more than 30 brands every save is rejected with 400. The page swallows that error. There is also no search box: `searchInput` and `setSearchInput` are destructured but no `SearchInput` is rendered.

## Evidence
- `BrandsPage.tsx:129-133`: `if (rows.length > 0 && !reorderIds) setReorderIds(rows.map(r => r.id))` runs only when `reorderIds` is null. `:136-140` resets only on `[refreshKey]`.
- `BrandsPage.tsx:111-118`: `reorderIds.map(id => rowMap.get(id)).filter(...)`. Rows not in `reorderIds` are dropped.
- `BrandsPage.tsx:86-98`: the fetcher returns `filtered.slice(offset, offset + limit)` with `pageSize: 30` (`:107`).
- `BrandsPage.tsx:161-168`: `PATCH /admin/brands/reorder { ids: reorderIds }`, then `catch { // Silently fail }`.
- `brands-management.ts:115-117`: `if (body.ids.length !== existingIds.size) return 400 "Request must include all brand IDs"`.
- `BrandsPage.tsx:103`: `search, searchInput, setSearchInput` are unused. There is no `SearchInput` import or element.

## Impact
With more than 30 brands, the owner cannot see or edit brands beyond the first page, cannot find a brand by name, and cannot reorder brands. The "Save order" button does nothing and shows no error.

## Fix
Derive `displayRows` from `rows` whenever `reorderIds` does not contain exactly the current row ids. Reset `reorderIds` when `rows` changes, not only on `refreshKey`. Reorder over the full list: either disable pagination while reordering, or send the full ordered id list (page-local order spliced into the full list). Render `<SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />` as `artifacts/store/AGENTS.md` prescribes. Show reorder, toggle and delete failures.

## Acceptance
- With 31+ brands, page 2 lists brands 31+.
- Searching for a brand that sorts after position 30 shows it.
- Moving a brand and pressing "Save order" persists with 31+ brands. A failure shows an error.

## Resolution
- Updated `artifacts/store/src/pages/admin/BrandsPage.tsx`: reset `reorderIds` whenever `rows` changes, fall back to `rows` in `displayRows` if IDs mismatch, render `<SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />`, and splice page-local reorder IDs into the full brand ID list when saving order across multiple pages.
- Updated `GET /admin/brands` in `artifacts/api-server/src/routes/admin/brands-management.ts` to paginate/search server-side.
- Tests: `artifacts/store/src/__tests__/round-b-pagination-search.test.ts`, `artifacts/store/src/__tests__/cat-026-brands-error-and-wildcard.test.ts`.
