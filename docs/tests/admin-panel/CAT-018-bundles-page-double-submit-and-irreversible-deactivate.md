# CAT-018: Bundles page allows double submit, cannot reactivate a bundle, and has no loading, empty or error state

Status: fixed
Severity: medium
Type: ux
Area: Admin > Bundles
Files: artifacts/store/src/pages/admin/BundlesPage.tsx:25, artifacts/store/src/pages/admin/BundlesPage.tsx:35, artifacts/store/src/pages/admin/BundlesPage.tsx:53, artifacts/store/src/pages/admin/BundlesPage.tsx:89, artifacts/store/src/pages/admin/BundlesPage.tsx:102, artifacts/store/src/pages/admin/BundlesPage.tsx:106

## Problem
The Save button is not disabled while the request is in flight, so a double click creates two identical bundles. Deactivation is one-way: inactive bundles render without Edit or Activate controls, and nothing in the UI sends `is_active: true`. The page has no loading indicator, no empty-state message, and a failed load renders as an empty list. Destructive deactivation uses the browser's `confirm()` instead of the shared `ConfirmDialog`. Editing an existing bundle replaces each line's product title with the bare SKU (or the variant UUID when there is no SKU).

## Evidence
- `BundlesPage.tsx:35-50`: `save` has no `saving` state. `:89`: `disabled={!draft.name.trim() || draft.lines.length === 0}` only.
- `BundlesPage.tsx:102-110`: `{b.is_active && (<> Redaktə ... Deaktiv et </>)}`. Inactive bundles get no controls.
- `BundlesPage.tsx:25`: `.then(r => (r.ok ? r.json() : [])).catch(() => {})`. There is no loading flag and no error.
- `BundlesPage.tsx:53`: `if (!confirm(...))`. `artifacts/store/AGENTS.md` requires `useConfirm()` plus `<ConfirmDialog>`.
- `BundlesPage.tsx:106`: `label: l.product_variants?.sku ?? l.variant_id`.

## Impact
Duplicate bundles appear at the till. A bundle deactivated by mistake cannot be restored without database access. The owner cannot tell "no bundles" from "failed to load".

## Fix
Add a `saving` flag that disables Save during the request. Show Edit and an "Activate" action for inactive bundles (`UpdateBundleBody` in `lib/api-zod/src/generated/api.ts:1147` already accepts `is_active`, so the existing `PUT /admin/bundles/:id` can do it). Add loading, empty and error states, switch to `useConfirm`, and include the product title in the GET select so edit labels stay readable.

## Acceptance
- Double-clicking Save creates exactly one bundle.
- An inactive bundle can be reactivated from the page.
- A failed `/admin/bundles` load shows an error with a retry action.

## Resolution
- Commit `ec35b00`:
  - `artifacts/api-server/src/routes/admin/bundles.ts`: `GET /admin/bundles` now selects `product_variants ( sku, products ( product_translations ( lang_code, title ) ) )`.
  - `artifacts/store/src/pages/admin/BundlesPage.tsx`: added `saving` in-flight guard disabling Save, `loading` and empty states, `Aktiv et` reactivation action (`PUT /admin/bundles/:id` with `is_active: true`) + Edit on inactive bundles, `useConfirm()` + `<ConfirmDialog>` instead of `confirm()`, and product-title line labels via `getTranslatedField`.
- Test: `BundlesPage shows error+retry on failed load and reactivates inactive bundles (CAT-018)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
