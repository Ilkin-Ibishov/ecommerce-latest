# CAT-016: Product form saves a blank (0) price and a "was" price lower than the price, and shows raw DB errors

Status: fixed
Severity: medium
Type: business
Area: Admin > Products > New / Edit product
Files: artifacts/store/src/pages/admin/ProductFormPage.tsx:117, artifacts/store/src/pages/admin/ProductFormPage.tsx:186, artifacts/store/src/pages/admin/ProductFormPage.tsx:335, artifacts/api-server/src/routes/admin/schemas.ts:43, artifacts/api-server/src/routes/admin/products.ts:69

## Problem
Client validation only checks that a slug and at least one title exist. The price input renders `0` as empty and parses empty input as `0`, so a product saved with no price is created at 0.00 AZN and sellable for free. Nothing checks that `original_price` (the struck-through "was" price) is greater than `price`, or that "on sale" has an `original_price`. The slug is never format-checked, so spaces and uppercase are accepted into URLs. Server errors are shown verbatim as Postgres messages.

## Evidence
- `ProductFormPage.tsx:118-120`: `if (!slug.trim() || !translations.some(t => t.title.trim()))` is the only check.
- `ProductFormPage.tsx:335-336`: `value={value || ""}` and `onChange(... parseFloat(e.target.value) || 0)`, so blank becomes 0.
- `schemas.ts:43`: `price: z.number().min(0)` (0 allowed). `:53`: `original_price` has no relation to `price`. `:42`: `slug: z.string()` (any string, including empty after trim on the server side).
- `ProductFormPage.tsx:186-190`: the discount hint is only shown when `originalPrice > price`. When it is lower, nothing warns, and the storefront shows a "was" price below the current price.
- `products.ts:69`: `res.status(400).json({ error: error.message })` surfaces messages such as `duplicate key value violates unique constraint "products_slug_key"` directly in the form (`ProductFormPage.tsx:140,173`).

## Impact
Products go live at 0 AZN by accident. "Sale" badges show nonsensical prices. Shop owners get unreadable database errors instead of "this slug or SKU is already used".

## Fix
Client side: require `price > 0` (stop coercing blank to 0, show the field error), require `original_price > price` when set, and require `original_price` when "on sale" is ticked. Validate slug against `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Mirror these as `.refine` rules in `CreateProductSchema`. Map `23505` on `products_slug_key` / `products_sku_key` to translated messages.

## Acceptance
- Saving with an empty price shows a field error and sends no request.
- Saving with `original_price <= price` is rejected client-side and by the API (400).
- A duplicate slug shows a translated "slug already in use" message.

## Resolution
- `ProductFormPage.tsx`: replaced zero-coercing numeric state with string price/original-price fields, added client validation for slug format (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), `price > 0`, `original_price > price` when set, and `original_price` required when `is_on_sale` is checked, with accessible inline field errors (`aria-invalid`, `aria-describedby`, `role="alert"`) and focus management; mapped `products_slug_key` / `products_sku_key` and raw DB constraint errors to translated user-facing messages.
- `schemas.ts`: updated `CreateProductSchema` (and `UpdateProductSchema`) to enforce slug regex, `price > 0`, `original_price > price`, and `original_price` required when `is_on_sale` is true.
- `products.ts`: added `sendProductDbError` mapping `23505` on `products_slug_key` / `products_sku_key` / `product_variants_sku_key` to explicit 409 codes and messages.
