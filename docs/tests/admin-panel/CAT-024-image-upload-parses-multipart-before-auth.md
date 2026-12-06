# CAT-024: Product image upload route buffers the multipart body before checking admin auth

Status: open
Severity: low
Type: security
Area: Admin > Products > Images (API)
Files: artifacts/api-server/src/routes/product-images.ts:318, artifacts/api-server/src/routes/product-images.ts:23

## Problem
`POST /admin/products/:id/images/upload` registers `upload.single("file")` before `requireAdmin`. Multer reads the whole file (up to 5 MB, in memory) for any caller, including anonymous ones, before the route decides whether the caller may upload. The sibling route `POST /admin/upload` in `admin/products.ts:24` puts `requireAdmin` first.

## Evidence
- `product-images.ts:318-321`: `router.post("/admin/products/:id/images/upload", upload.single("file"), requireAdmin, ...)`.
- `product-images.ts:23-26`: `multer.memoryStorage()`, `fileSize: 5 * 1024 * 1024`.

## Impact
Unauthenticated clients can make the API buffer 5 MB per request in memory, an easy resource-exhaustion vector against a small shop's single API process.

## Fix
Swap the middleware order to `requireAdmin, upload.single("file")`.

## Acceptance
- An unauthenticated multipart POST to the route returns 403 without the file being read (a test with a body larger than 5 MB gets 403, not 413).
