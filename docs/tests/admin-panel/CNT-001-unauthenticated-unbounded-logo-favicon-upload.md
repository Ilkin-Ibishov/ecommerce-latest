# CNT-001: Logo/favicon upload buffers any-size file in memory before the admin check

Status: fixed
Severity: high
Type: security
Area: Settings API (`/site-settings/upload/*`)
Files: artifacts/api-server/src/routes/site-settings.ts:299, artifacts/api-server/src/routes/site-settings.ts:373, artifacts/api-server/src/routes/site-settings.ts:381, artifacts/api-server/src/routes/admin/products.ts:13

## Problem
The logo and favicon upload routes run `upload.single("file")` before `requireAdmin`. The multer
instance uses `memoryStorage()` with no `limits`. Anyone, signed in or not, can stream a multipart
body of any size. The server reads it all into RAM, and only then returns 403.

## Evidence
```ts
// site-settings.ts:299
const upload = multer({ storage: multer.memoryStorage() });
// site-settings.ts:373 / :381
router.post("/site-settings/upload/logo", upload.single("file"), requireAdmin, ...);
router.post("/site-settings/upload/favicon", upload.single("file"), requireAdmin, ...);
```
Compare `admin/products.ts:13`, which sets `limits: { fileSize: 10 * 1024 * 1024 }`. The
`express.json({ limit: "100kb" })` in `app.ts:73` does not apply to multipart bodies. The global rate
limit (`app.ts:36-46`, 100 req/min/IP) still allows 100 unbounded uploads per minute per IP.

## Impact
An anonymous attacker can exhaust the API process memory. That takes the whole shop down: the
storefront, checkout and the till all use this API.

## Fix
In `site-settings.ts`, put `requireAdmin` before `upload.single("file")` on both routes. Also give
the multer instance a `limits.fileSize` (logo/favicon are small; the `asset-uploader` category limits
are the reference).

## Acceptance
- An unauthenticated multipart POST to `/api/site-settings/upload/logo` gets 403 before the body is buffered.
- An admin upload over the size limit gets 413/400, not a 500 or an OOM.
- A unit/integration test covers the 403-before-parse order for both routes.

## Resolution
- **Commit:** `93eba97`
- **Changes:** Moved `requireAdmin` ahead of multer on `POST /site-settings/upload/logo` and `POST /site-settings/upload/favicon` in `artifacts/api-server/src/routes/site-settings.ts`, added category-specific multer `limits` (`2 MB` logo, `512 KB` favicon, `files: 1`) matching `asset-uploader.ts`, and wrapped `multer.MulterError` handling so oversized uploads return `413` (and malformed multipart errors return `400`) instead of `500`.
- **Tests:** `artifacts/store/src/__tests__/cnt-001-site-settings-upload.test.ts` (6 tests covering 403-before-buffering on oversized unauthenticated logo/favicon POSTs, 413 on oversized admin logo/favicon uploads, 415 on non-image payloads, and 200 on valid PNG upload).
