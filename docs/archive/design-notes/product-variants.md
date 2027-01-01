# Product Variants (Issue #754)

Status: Phase 1 in progress on `feat/product-variants-754`.
Full PO/BA specification and acceptance criteria: GitHub Issue #754.

## Context

The database schema (`product_option_types`, `product_option_values`, `variant_option_values`,
`product_variants`), CSV import (`product-import-variants.ts`), and counter/order-desk lookup
(`counter_lookup` RPC, `LookupItemList.tsx`, `VariantSearch.tsx`) already support option-based
product variants. However, the Admin Product UI and Storefront/Cart/Checkout do not use them yet:

- `/admin/products/new` renders no variants section; variants are added only on `/edit`.
- `ProductVariantManager` and `VariantFormFields` have no option selectors, send no
  `option_value_ids`, and display only SKU strings.
- `GET /admin/products/:id/variants` does not join `product_option_types.name` or return the
  product's `option_types`.
- No CRUD endpoints exist for `product_option_types` / `product_option_values`.
- Storefront (`ProductPage`, `ProductDetail`), cart (`CartItem`, `cart_items`),
  `POST /products/prices`, and `CheckoutPage` carry only `product_id`, falling back to
  `is_default` while summing availability across all variants.

## Phased Plan

1. **Phase 1 — Option API, Admin Variant Options UI & Form Bug Fixes (no DB migration):**
   - Pure helper `artifacts/api-server/src/lib/inventory/variant-options.ts` (under 200 lines).
   - Routes `artifacts/api-server/src/routes/inventory-options.ts` (under 200 lines):
     - `POST /admin/products/:id/options` (`products.manage`)
     - `POST /admin/options/:optionTypeId/values` (`products.manage`)
     - `DELETE /admin/options/:optionTypeId` (`products.manage`, `409` if in use)
     - `DELETE /admin/option-values/:valueId` (`products.manage`, `409` if in use)
   - Extend `GET /admin/products/:id/variants` with `option_types` and structured variant `options`.
   - Validate `option_value_ids` on `POST /admin/products/:id/variants` and allow updating them on
     `PATCH /admin/variants/:id` (same store + product, at most one value per option type, no
     duplicate combination across sibling variants).
   - OpenAPI spec updated first, then Orval codegen (`pnpm --filter @workspace/api-spec run codegen`).
   - Admin UI: `ProductOptionsPanel.tsx`, option selectors and badges in `ProductVariantManager` /
     `VariantFormFields`, `unit_of_measure` in edit mode, string price input (requiring `price > 0`
     for tracked variants; `track_stock = false` services may remain `0` per `docs/rules/02-catalog-and-prices.md`),
     barcode layout fix in `ProductBarcodePanel`, empty-title validation fix in `ProductFormPage`,
     clean initial state in `SaveBar`, `X` icon on cancel toggle, i18n keys in `az`/`en`/`ru`.
2. **Phase 2 — Inline Variant Matrix on `/admin/products/new`.**
3. **Phase 3 — Storefront Option Picker, `variant_id` Cart & Checkout** (migration for
   `cart_items.variant_id`, RLS, pgTAP, E2E).
4. **Phase 4 — Variant Lifecycle & Media** (`is_default` switching, variant archive,
   `product_images.variant_id`).

## Invariants Kept

- Stock lives only on `product_variants` and changes only via `stock_movements`.
- No `has_variants` flag; a simple product stays a product with one `is_default` variant.
- Services (`track_stock = false`) may still have `price = 0`; tracked goods require `price > 0`
  in the admin variant UI.
- Option uniqueness and tenant scoping are checked server-side using the store-scoped `req.admin`
  client before mutating variants.
- Every new route is registered in `lib/route-permissions/stock.ts` and `lib/api-spec/openapi.yaml`.
