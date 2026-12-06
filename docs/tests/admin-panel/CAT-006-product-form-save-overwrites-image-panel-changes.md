# CAT-006: Saving the product edit form overwrites the images managed by the image panel

Status: fixed
Severity: high
Type: defect
Area: Admin > Products > Edit product
Files: artifacts/store/src/pages/admin/ProductFormPage.tsx:80, artifacts/store/src/pages/admin/ProductFormPage.tsx:129, artifacts/store/src/pages/admin/ProductFormPage.tsx:258, artifacts/api-server/src/routes/admin/products.ts:204, artifacts/api-server/src/routes/product-images.ts:536, supabase/migrations/20261130061537_remote_schema.sql:459

## Problem
In edit mode the page renders `ProductImagePanel`, which adds, reorders and deletes images immediately through `/admin/products/:id/images*`. The form, however, keeps its own `images` state captured once at page load and sends it on Save. `PATCH /admin/products/:id` deletes every `product_images` row and re-inserts that stale snapshot. Every image change made in the panel during the session is reverted. Re-inserted rows also lose their `source` (it falls back to `'paste'`) and get new ids.

## Evidence
- `ProductFormPage.tsx:80`: `setImages(...data.product_images...)` runs once on load. In edit mode nothing updates `images` afterwards; the form's own uploader is only rendered when `!productId` (`:258-286`).
- `ProductFormPage.tsx:129`: `images,` is part of the PATCH body.
- `products.ts:204-205`: `delete().eq("product_id", id)`, then insert of `{ product_id, url, alt_text, sort_order }`. There is no `source`.
- `remote_schema.sql:459`: `"source" text NOT NULL DEFAULT 'paste'`.
- `product-images.ts:536-555`: storage cleanup only runs when `image.source === "upload"`. Once an uploaded image has been rewritten as `paste`, deleting it later leaves the file orphaned in storage.

## Impact
The owner adds or reorders images, then presses Save Product, and the images silently revert. Uploaded files leak in storage. (CAT-001 currently hides this, because the panel's requests fail; fixing CAT-001 exposes it.)

## Fix
In edit mode, leave `images` out of the PATCH body. Make the PATCH handler touch `product_images` only when `images` is present in the body (`'images' in req.body`). Image management for existing products belongs to the image routes alone.

## Acceptance
- Add an image in the panel, change the title, press Save: the image is still there after a reload, with its original `source`.
- An API test: a PATCH without `images` leaves `product_images` rows and ids unchanged.

## Resolution
- **What changed:** Updated `ProductFormPage.tsx` to omit `images` from the PATCH payload when editing an existing product (`!productId ? { images } : {}`), and updated `PATCH /admin/products/:id` in `artifacts/api-server/src/routes/admin/products.ts` to delete/re-insert `product_images` only when `images` is present on `req.body`.
- **Commit:** `c9dce3e`
- **Tests:** `artifacts/store/src/__tests__/cat-products-write-api.test.ts` (`CAT-006 & CAT-007 API`, image preservation test) and `artifacts/store/src/__tests__/cat-product-form-images.test.ts` (`CAT-006 UI`, 1 test)
