# CAT-021: Catalog components hard-code English or Azerbaijani UI strings and always show `az` titles

Status: fixed
Severity: medium
Type: i18n
Area: Admin > Products, Product images, Variants, Inventory, Bundles, Categories
Files: artifacts/store/src/components/admin/ProductImagePanel.tsx:19, artifacts/store/src/components/admin/ImageGrid.tsx:70, artifacts/store/src/components/admin/ImageSearchTab.tsx:92, artifacts/store/src/components/admin/ImagePasteTab.tsx:114, artifacts/store/src/components/admin/ImageUploadTab.tsx:54, artifacts/store/src/components/admin/ImageBarcodeTab.tsx:159, artifacts/store/src/components/admin/ProductVariantManager.tsx:91, artifacts/store/src/components/admin/VariantMovementHistoryModal.tsx:19, artifacts/store/src/components/admin/StockCell.tsx:6, artifacts/store/src/components/admin/PriceCell.tsx:49, artifacts/store/src/pages/admin/BundlesPage.tsx:53, artifacts/store/src/pages/admin/InventoryPage.tsx:286, artifacts/store/src/pages/admin/ProductsPage.tsx:322, artifacts/store/src/pages/admin/CategoriesPage.tsx:33

## Problem
`artifacts/store/AGENTS.md` requires every visible string to go through `t()`. None of the image components, the variant manager, the movement-history modal, `StockCell` or `PriceCell` import `useI18n`; all their text is English literals. `BundlesPage` is entirely Azerbaijani literals. `InventoryPage` mixes `t()` with English literals. Product and category names are always read from the `az` translation, whatever the admin's locale.

## Evidence
- `ProductImagePanel.tsx:19-24` (tab labels "Search", "Barcode", "Paste", "Upload"), `:100` "Product Images", `:128` "Loading images...", `:205` "Maximum images reached...".
- `ImageGrid.tsx:70-71` "Delete Image", "Are you sure...", `:156` "No images yet...", `:224` "Primary", `:236` `confirmLabel="Delete"`.
- `ImageSearchTab.tsx:92`, `:107`, `:114`. `ImagePasteTab.tsx:35`, `:90`, `:100`, `:114`. `ImageUploadTab.tsx:54`, `:57`, `:142`. `ImageBarcodeTab.tsx:159`.
- `ProductVariantManager.tsx:91-184`: every label ("Product Variants & Stock", "Add Variant", "Price (AZN)", "Create Variant", "on hand", "Audit", ...).
- `VariantMovementHistoryModal.tsx:19-31` (`REASON_LABELS`), `:69`, `:82`, `:87`, `:106`.
- `StockCell.tsx:6-13` (`REASONS` labels), `:29`, `:69`. `PriceCell.tsx:49` `title="Click to edit price"`.
- `BundlesPage.tsx:53`, `:61`, `:62`, `:68`, `:71`, `:89`, `:90`, `:107`, `:108` (for example "Dəstlər", "Yeni dəst", "Yadda saxla").
- `InventoryPage.tsx:286` `Deficit (...)`, `:296-299` CSV headers, `:327` "Deposits & Holds", `:340` "Physical Stocktake", `:394` "Promises Exceed Stock", `:495` "On Hand (H)".
- `az` hard-coded: `ProductsPage.tsx:153-154` and `:322`, `ProductFormPage.tsx:293`, `CategoryFilter.tsx:25`, `InventoryPage.tsx:187`, `CategoriesPage.tsx:32-33` (default `"az"` and literal fallback `"Untitled"`).

## Impact
Russian- and English-locale admins get a mixed-language panel. Azerbaijani-locale admins get English on the most-used product screens. Products with no `az` title show "Untitled" or "Unknown" even when ru/en titles exist.

## Fix
Add `Admin.*` keys for each literal in all three dictionaries (skill `locale-key-add`; the `i18n-consistency` test enforces identical keys), and replace the literals with `t()`. Use the admin's active locale (from `useI18n()`) as the language argument of `getTranslatedField`, falling back to any available translation.

## Acceptance
- `grep` for the literals listed above finds no matches in these files.
- Switching the admin locale to ru changes every catalog label, and product titles display in ru where one exists.
- The `i18n-consistency` test passes.

## Resolution
Catalog components (image panel/tabs/grid, variant manager, movement history, StockCell, PriceCell), BundlesPage and InventoryPage now use new `Admin.ProductImages/StockReasons/Variants/StockCell/Bundles` and `Admin.Inventory.*` keys in az/ru/en. Product/category titles use the admin locale (`CategoriesPage`, `ProductsPage`, `ProductFormPage`, `CategoryFilter`) via `getTranslatedField`/`getTitle` with an `Admin.*` untitled fallback.

Commit `7dd400e`. Test: `i18n-round-e-admin-strings.test.ts` (offline Vitest).
