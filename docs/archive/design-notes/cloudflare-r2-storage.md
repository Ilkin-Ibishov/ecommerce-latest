# Design note: Cloudflare R2 image storage (#437)

Issue #437 moves uploaded product images and store assets from Supabase Storage to Cloudflare R2 so the platform
gains a 10× larger free storage tier (10 GB vs 1 GB), \$0 egress (vs 5 GB uncached / 5 GB cached on Supabase Free),
and faster edge delivery under our own domain.

Status: **approved** by the owner on 2026-12-21 (decisions: `wsrv.nl` for image resizing, `aws4fetch` S3 client, one bucket per environment).

## 1. Current state

Every upload and delete today talks directly to Supabase Storage across four files:

| File | Current bucket | Key pattern | Operation |
|---|---|---|---|
| `artifacts/api-server/src/routes/admin/products-upload.ts` | `product-images` | `{storeId}/{ts}-{rand}.{ext}` | Upload (`POST /api/admin/upload`, max 10 MB) |
| `artifacts/api-server/src/lib/asset-uploader.ts` | `site-assets` | `{storeId}/{logos\|favicons\|products}/{ts}-{hex16}.{ext}` | Upload + delete previous (`POST /admin/products/:id/images/upload`, `POST /admin/site-settings/upload/:type`) |
| `artifacts/api-server/src/routes/product-images-manage.ts` | `site-assets` | parsed via `ownedStoragePath` | Fire-and-forget delete on `DELETE /admin/products/:id/images/:imageId` |
| `artifacts/api-server/src/lib/platform/purge-store.ts` | `product-images`, `site-assets` | `{storeId}/...` | Recursive list + delete on store purge |

Database columns store full public URLs (`product_images.url`, `site_settings.logo_url`, `site_settings.favicon_url`,
`categories.icon_url`, `banners.image_url`, `brand_entries.logo_url`). No schema change is needed: the storefront
and `artifacts/store/src/lib/image-proxy.ts` already render any `https://` URL.

Notice one existing bug this also fixes: `product-images-manage.ts` only checks the `site-assets` bucket on delete,
so files uploaded through `POST /api/admin/upload` (`product-images`) are never removed from storage when deleted.

## 2. Architecture decisions

### 2.1 One R2 bucket per environment (deviation from two-bucket layout)

Instead of mirroring Supabase's two buckets (`product-images` and `site-assets`), use **one R2 bucket per
environment** mounted on one custom domain:

| Environment | Bucket | Custom domain |
|---|---|---|
| Production | `satio-media-prod` | `https://media.satio.website` |
| Test | `satio-media-test` | `https://media-test.satio.website` |

Object keys stay separated by folder under the store prefix:

- `{storeId}/products/{timestamp}-{hex16}.{ext}` (via `/admin/products/:id/images/upload`)
- `{storeId}/uploads/{timestamp}-{hex16}.{ext}` (via `/admin/upload`)
- `{storeId}/logos/{timestamp}-{hex16}.{ext}` (via `/admin/site-settings/upload/logo`)
- `{storeId}/favicons/{timestamp}-{hex16}.{ext}` (via `/admin/site-settings/upload/favicon`)

**Trade-off:** One bucket means one custom domain, one DNS record, one set of Railway env vars, one `ListObjectsV2`
walk on store purge, and zero bucket mismatch on delete. Separate buckets would double Cloudflare config for no
isolation benefit, because public read access and tenant-prefix enforcement are identical for both.

### 2.2 Direct S3 API from Railway using `aws4fetch`

The API server runs on Railway (Node 24, Express 5), not inside Cloudflare Workers, so a Workers R2 binding is not
directly available. Routing uploads through a Worker proxy would add a hop, a new auth surface, and Worker body-size
limits. Calling R2's S3-compatible endpoint (`https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com`) directly from
`api-server` is simpler and faster.

**Client choice (`aws4fetch` vs `@aws-sdk/client-s3`):**
- **Recommended: `aws4fetch`** (~5 KB, zero transitive dependencies, uses Node 24's built-in `fetch` and Web Crypto).
  We only need 4 S3 calls: `PUT` (`PutObject`), `DELETE` (`DeleteObject`), `GET ?list-type=2` (`ListObjectsV2`), and
  `HEAD` (`HeadObject` in the backfill script). Small bundle, fast Railway builds, no AWS SDK version churn against
  `minimumReleaseAge`.
- **Alternative: `@aws-sdk/client-s3`** (~15 MB, many transitive packages, typed XML parsing out of the box). Heavier
  than needed for 4 simple operations.

### 2.3 Storage module & zero-downtime fallback

Introduce a small storage facade under `artifacts/api-server/src/lib/`:

- `r2-client.ts` (<180 lines): S3 SigV4 wrapper around `aws4fetch` for `putObject`, `deleteObject`, `listKeysByPrefix`,
  and `deleteByPrefix`. Sets `Cache-Control: public, max-age=31536000, immutable` on every upload (all keys contain a
  timestamp + random hex, so URLs never overwrite in place).
- `object-storage.ts` (<150 lines): selects the active writer based on env vars and routes deletes by URL origin:
  - **Uploads:** write to R2 when `R2_*` env vars are configured; fall back to Supabase Storage when none are set (so
    local dev, CI, and unconfigured environments keep working without R2 credentials).
  - **Single deletes (`deletePreviousAsset`, `DELETE /admin/products/:id/images/:imageId`):** inspect the URL via
    `parseOwnedStorageObject(url, storeId)`:
    - R2 custom-domain URL owned by `storeId` → delete from R2.
    - Supabase `/storage/v1/object/public/{bucket}/...` URL owned by `storeId` → delete from Supabase Storage.
    - Any other URL (external or another store) → no-op + warn log.
  - **Store purge (`purgeSharedStore`):** delete `{storeId}/` from R2 (when R2 is configured) **and** from Supabase
    Storage (`product-images`, `site-assets`) so legacy objects are not orphaned.

### 2.4 Environment variables & startup validation

New optional Railway env vars for `api-server`:

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`
- `R2_PUBLIC_URL` (must be `https://...`, trailing slash stripped)

In `artifacts/api-server/src/lib/production-config.ts`:
- If **some** (1–4) `R2_*` vars are set → **startup error** (refuse to start with half-configured R2).
- If `R2_PUBLIC_URL` is set without `https://` in production → **startup error**.
- If **none** are set in production → **warning** (falls back to Supabase Storage until cutover).

### 2.5 Tenant isolation (replacing Supabase Storage RLS)

R2 does not have Supabase RLS, so `api-server` enforces every boundary:

1. **Upload keys** are always constructed server-side as `${storeId}/...` from `storeIdOf(req)`; client filenames are
   never used in paths.
2. **URL parsing (`storage-path.ts`)** extends `ownedStoragePath` with `ownedR2Path(url, publicBaseUrl, storeId)`:
   - Exact origin match against `R2_PUBLIC_URL`.
   - Rejects `.`, `..`, empty segments, backslashes, and malformed percent-encoding.
   - Requires key prefix `${storeId.toLowerCase()}/` (with trailing slash — blocks lookalike store IDs).
   - Unlike Supabase, R2 has **no** unprefixed `FIRST_STORE_ID` legacy exception.
3. **Purge prefix** validates `storeId` against the UUID regex and always passes `Prefix: "${storeId}/"`.
4. **R2 API token** is scoped to the single bucket with Object Read & Write only; the public custom domain serves
   `GET`/`HEAD` only (no directory listing).
5. Existing magic-byte MIME (`detectMimeType`) and dimension (`getImageDimensions`) checks remain untouched.

### 2.6 Image optimization (`wsrv.nl` vs Cloudflare Image Transformations)

- **Recommended now: keep `wsrv.nl`** pointing at `https://media.satio.website/...` for product thumbnails, gallery,
  lightbox, and hero `srcSet` (`artifacts/store/src/lib/image-proxy.ts`, `cloudflare/worker.ts`), while logos and
  favicons load directly from `https://media.satio.website/...`.
  - **Why:** `wsrv.nl` runs on Cloudflare's CDN at **\$0** for unlimited transforms. Cloudflare Image Transformations
    (`/cdn-cgi/image/...`) only includes 5,000 free unique transforms/month (\$0.50/1,000 after), which 15–20 active
    shops with 3 presets per product would exceed. Meanwhile, moving the origin to R2 eliminates Supabase egress even
    on `wsrv.nl` cache misses and speeds up direct/fallback loads.
- **Easy future switch:** Because Postgres stores raw R2 URLs (never proxied URLs), switching `image-proxy.ts` to
  `/cdn-cgi/image/...` later is a one-file frontend change.

### 2.7 Backfill for existing objects

Add an idempotent CLI script `scripts/migrate-storage-to-r2.ts` (flags: `--dry-run`, `--store-id <uuid>`):

1. Scans `product_images.url`, `site_settings.logo_url`, `site_settings.favicon_url`, `categories.icon_url`,
   `banners.image_url`, and `brand_entries.logo_url` for rows matching `/storage/v1/object/public/`.
2. Downloads each object from Supabase Storage, maps its key to `{storeId}/{folder}/{file}` (assigning `FIRST_STORE_ID`
   for legacy unprefixed paths), checks `HeadObject` on R2 to skip already-migrated keys, and uploads with original
   `Content-Type` and `Cache-Control: public, max-age=31536000, immutable`.
3. Updates the DB column to `https://{R2_PUBLIC_URL}/{key}`.
4. Leaves Supabase Storage objects untouched until the owner verifies storefront and admin, then old Supabase objects
   can be removed in a separate pass.

## 3. Implementation plan (after approval)

1. **R2 client & storage abstraction:** add `aws4fetch` to `@workspace/api-server`, create `r2-client.ts` and
   `object-storage.ts`, add unit tests (mocked `fetch`: PUT headers, DELETE, paginated `ListObjectsV2`, UUID prefix
   guard).
2. **Ownership parser & startup checks:** extend `storage-path.ts` with `ownedR2Path` + `parseOwnedStorageObject`, add
   partial-config checks to `production-config.ts`, add unit tests (cross-store, lookalike prefix, path traversal,
   percent-encoding, partial R2 env).
3. **Wire routes & purge:** update `asset-uploader.ts`, `routes/admin/products-upload.ts`,
   `routes/product-images-manage.ts`, and `lib/platform/purge-store.ts` to use `object-storage.ts`; update existing
   unit tests (`purge-store.test.ts`, `store-isolation-drill.test.ts`, `cat-image-delete-api.test.ts`,
   `cnt-001-site-settings-upload.test.ts`). Also check `scripts/audit/rules/admin-client-allow-list.mjs` if
   `asset-uploader.ts` no longer calls `getAdminSupabase()` directly.
4. **Backfill script & ops docs:** add `scripts/migrate-storage-to-r2.ts` with dry-run unit tests; document R2 bucket,
   custom domain, and Railway env setup in `docs/knowledgebase/production-setup.md` and
   `docs/knowledgebase/test-deployment.md`.

## 4. Verification plan

- Offline: `pnpm run typecheck`, `pnpm test:unit` (covers R2 client, `ownedR2Path`, dual-provider delete, purge
  isolation, partial-env startup guard), `pnpm run audit:invariants`, `pnpm run docs:index`, `pnpm run docs:size`.
- Live smoke (on `test.satio.website` once `satio-media-test` + Railway env vars are set): upload product image,
  upload logo/favicon, verify `https://media-test.satio.website/{storeId}/...` returns `200` with immutable
  `Cache-Control`, delete image and confirm `404` on R2, verify legacy Supabase image URL still renders.

## 5. Questions for the owner

Defaults below will be used unless you prefer otherwise:

1. **Custom domains:** `media.satio.website` (prod) and `media-test.satio.website` (test) — OK?
2. **Image resizing:** Keep `wsrv.nl` in front of R2 (\$0) for now, rather than Cloudflare Image Transformations
   (5,000 free/month)? *(Recommended: keep `wsrv.nl`.)*
3. **S3 client:** `aws4fetch` (~5 KB, zero deps) over `@aws-sdk/client-s3`? *(Recommended: `aws4fetch`.)*
4. **Cloudflare R2 setup:** R2 requires a payment card on file in Cloudflare (even for the 10 GB free tier). Once
   approved, will you create the two buckets + scoped API tokens + custom domains in Cloudflare Dashboard, or should we
   configure them via Cloudflare CLI/MCP?
