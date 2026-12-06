# CAT-027: Product brand is free text, unrelated to the Brands list the admin manages

Status: fixed
Severity: low
Type: design
Area: Admin > Product form, Brands
Files: artifacts/store/src/pages/admin/ProductFormPage.tsx:182, artifacts/api-server/src/routes/admin/products.ts:65, supabase/migrations/20261130061537_remote_schema.sql:531, artifacts/api-server/src/routes/admin/brands-management.ts:10

## Problem
The admin has a Brands page (`brand_entries`: name, logo, order, active), but a product's brand is a free-text `products.brand` column typed by hand in the product form. Nothing links the two. Renaming, deactivating or deleting a brand has no effect on products, typos create "different" brands, and the product form offers no pick-list of existing brands.

## Evidence
- `ProductFormPage.tsx:182`: `<F label={t("Admin.ProductForm.labelBrand")} value={brand} onChange={setBrand} ...>`, a plain text input.
- `products.ts:65` and `:156`: `brand: brand ?? null` is stored as text.
- `remote_schema.sql:531`: `"brand" text` on `products`. There is no `brand_id` column anywhere in the schema.
- `brand_entries` is read only by `brands-management.ts` and `brands-public.ts` (the storefront banner).

## Impact
Brand-based search and filtering are only as good as the owner's typing. The Brands page looks authoritative but does not control product data.

## Fix
Smallest step without a schema change: in the product form, offer the active `brand_entries` names as suggestions via a native `<datalist>` bound to `GET /admin/brands`. A real `brand_id` foreign key needs a migration and a spec; raise it with the architect.

## Acceptance
- The product form's brand field suggests existing brand names.

## Resolution
Closed 2026-12-06 in Round C. Updated `ProductFormPage.tsx` to fetch active brands from `GET /admin/brands` and bind the brand input to an HTML `<datalist>` of active brand names while keeping legacy/custom values editable. Verified in `artifacts/store/src/__tests__/cat-014-023-027-ui.test.ts`.
