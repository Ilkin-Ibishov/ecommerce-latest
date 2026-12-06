# CAT-002: Inline price edit and bulk price update are always rejected, but the UI reports success

Status: fixed
Severity: critical
Type: bug
Area: Admin > Products list (PriceCell, BulkPriceModal)
Files: artifacts/store/src/components/admin/PriceCell.tsx:22, artifacts/store/src/components/admin/BulkPriceModal.tsx:33, artifacts/api-server/src/routes/admin/schemas.ts:40, artifacts/api-server/src/routes/admin/schemas.ts:61, artifacts/api-server/src/routes/admin/products.ts:144, artifacts/api-server/src/middlewares/validate.ts:12

## Problem
`PriceCell` and `BulkPriceModal` both send `PATCH /admin/products/:id` with the body `{ price }`. That route is guarded by `validate(UpdateProductSchema)`, and `UpdateProductSchema` is `CreateProductSchema`, which requires `slug: z.string()`. Every inline or bulk price change is therefore rejected with 400. `PriceCell` ignores the response and shows the new price anyway. `BulkPriceModal` ignores every response, reloads, and closes, so the old prices reappear with no error.

## Evidence
- `PriceCell.tsx:22-27`: `await adminFetch(... { method: "PATCH", body: JSON.stringify({ price: newPrice }) }); ... onSaved(productId, newPrice);`. No `res.ok` check.
- `BulkPriceModal.tsx:33-36`: the same body `{ price: ... }`, with the response discarded.
- `schemas.ts:42`: `slug: z.string()` (required). `schemas.ts:61`: `export const UpdateProductSchema = CreateProductSchema;`.
- `validate.ts:12-15`: a failed `safeParse` returns `400 { error }`.
- Latent hazard: the PATCH handler is not partial-update aware. `products.ts:152-158` writes `sku: sku ?? null`, `is_featured: !!is_featured`, `brand: brand ?? null`, `original_price: original_price ?? null`, `sort_order: sort_order ?? 0`. Lines `201-211` then delete all translations, images, categories and specs before re-inserting whatever the body carries. If the schema were simply made `.partial()`, a price-only PATCH would wipe the product's SKU, flags, brand, titles, images, categories and specs.

## Impact
The shop owner believes the price changed (inline edit) or that the bulk update ran. Customers keep paying the old price, and nothing tells the owner the save failed.

## Fix
Add a dedicated price-only endpoint, for example `PATCH /admin/products/:id/price`, validated with `z.object({ price: z.number().min(0).max(9999999) })`. It updates `products.price` and the default variant's `product_variants.price` together. Point `PriceCell` and `BulkPriceModal` at it, check `res.ok`, and on failure show an error and revert the cell. Do not make `UpdateProductSchema` partial unless the PATCH handler is rewritten to touch only the fields present.

## Acceptance
- An inline price edit persists after a page reload.
- A bulk price update over N products persists all N, or reports which ones failed.
- A failing save shows an error and the cell reverts to the stored price.
- An API test: a price-only update leaves sku, flags, translations, images, categories and specs unchanged.

## Resolution
- **What changed:** Added `PATCH /admin/products/:id/price` in `artifacts/api-server/src/routes/admin/products.ts` (validated with `UpdateProductPriceSchema`, updating the default `product_variants.price` with `.select("id")` first so `404` aborts before `products.price` is touched, then updating `products.price`); updated `PriceCell.tsx` and `BulkPriceModal.tsx` to call `/price`, check `!res.ok`, reject negative/non-finite prices and `<= 0%` or `>= 100%` discounts visibly (`role="alert"`), snapshot targets on open and avoid calling `onComplete()` while partial failures remain (retaining failed items for retry and refreshing on close after partial success), and guard IME Enter. Also updated `artifacts/api-server/tests/admin-routes.test.ts`.
- **Commits:** `d0c140d`, `766431d`, `f11df33`
- **Tests:** `artifacts/store/src/__tests__/cat-products-price-stock-api.test.ts` (`CAT-002 API`, 3 tests), `artifacts/store/src/__tests__/cat-price-editing.test.ts` (`CAT-002 UI: PriceCell`, 4 tests), and `artifacts/store/src/__tests__/cat-bulk-price-modal.test.ts` (`CAT-002 UI: BulkPriceModal`, 4 tests)
