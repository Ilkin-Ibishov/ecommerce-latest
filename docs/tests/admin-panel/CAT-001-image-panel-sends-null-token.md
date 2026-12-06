# CAT-001: Product image panel always sends `Bearer null` and every image call is rejected

Status: fixed
Severity: critical
Type: bug
Area: Admin > Products > Edit product > Images
Files: artifacts/store/src/components/admin/ProductImagePanel.tsx:50, artifacts/store/src/components/admin/ProductImagePanel.tsx:78, artifacts/store/src/components/admin/ImageGrid.tsx:53, artifacts/store/src/components/admin/ImageGrid.tsx:79, artifacts/store/src/components/admin/ImagePasteTab.tsx:83, artifacts/store/src/components/admin/ImageUploadTab.tsx:134, artifacts/store/src/components/admin/ImageBarcodeTab.tsx:65, artifacts/store/src/lib/admin-fetch.ts:3, artifacts/api-server/src/lib/supabase.ts:26

## Problem
The image panel on the product edit page authenticates with `localStorage.getItem("admin_token")`. Nothing in the repository ever writes that key, so every request carries `Authorization: Bearer null`. `requireAdmin` cannot resolve a user from that token and answers 403. Only the search tab works, because it uses `adminFetch`, which reads the Supabase session.

## Evidence
- `ProductImagePanel.tsx:50` and `:78`: header `Authorization` built from the template `Bearer ${localStorage.getItem("admin_token")}`. The same literal is in `ImageGrid.tsx:53,79`, `ImagePasteTab.tsx:83`, `ImageUploadTab.tsx:134` and `ImageBarcodeTab.tsx:65`.
- A repo-wide grep for `admin_token` matches only these 7 reads. No `setItem` exists.
- `admin-fetch.ts:5-10` builds the real header from `supabase.auth.getSession()`.
- `lib/supabase.ts:27-31`: `requireAdmin` calls `auth.getUser()` with the token. `null` resolves to no user, so the result is 403.
- The failures are silent. `ProductImagePanel.tsx:53-59` (`if (res.ok)` plus an empty `catch`) shows "No images yet" for a product that has images. The POST loop at `:73-82` never checks `res.ok`.

## Impact
On an existing product, the shop owner cannot list, add (paste, barcode, upload or search selection), reorder or delete images. The panel shows an empty grid even when the product has images, and it reports no error.

## Fix
Replace every hand-built `fetch(..., { headers: { Authorization: ... admin_token } })` in `ProductImagePanel`, `ImageGrid`, `ImagePasteTab`, `ImageUploadTab` and `ImageBarcodeTab` with `adminFetch` / `adminJson` from `@/lib/admin-fetch`. `adminFetch` already skips the JSON content type for `FormData`. Show the error when `!res.ok` instead of swallowing it.

## Acceptance
- `grep -rn admin_token artifacts/store/src` returns nothing.
- On an existing product, the panel lists its images. Paste, upload, barcode and search-add each create a row. Reorder and delete persist after a reload.
- A failed request shows an error message in the panel. The grid does not fall back to empty.
- A unit test asserts that the image components call `adminFetch`, not `fetch` with `admin_token`.

## Resolution
- **What changed:** Replaced all `fetch(..., { headers: { Authorization: Bearer ${localStorage.getItem("admin_token")} } })` calls in `ProductImagePanel.tsx`, `ImageGrid.tsx`, `ImagePasteTab.tsx`, `ImageUploadTab.tsx`, and `ImageBarcodeTab.tsx` with `adminFetch` from `@/lib/admin-fetch`; checked `!res.ok` and surfaced `role="alert"` errors instead of falling back to an empty grid; added `event.isComposing` Enter guard in `ImageSearchTab.tsx`.
- **Commits:** `19d1947`, `766431d`
- **Tests:** `artifacts/store/src/__tests__/cat-image-panel-auth.test.ts` (7 tests) and `artifacts/store/src/__tests__/cat-image-delete-api.test.ts` (1 test)
