# CAT-022: Catalog pages have unnamed icon buttons, unassociated labels, and modals without dialog semantics

Status: fixed
Severity: medium
Type: a11y
Area: Admin > Products, Product form, Categories, Brands, Bulk price, Variants, Product images
Files: artifacts/store/src/pages/admin/ProductsPage.tsx:293, artifacts/store/src/pages/admin/ProductsPage.tsx:366, artifacts/store/src/pages/admin/CategoriesPage.tsx:224, artifacts/store/src/pages/admin/ProductFormPage.tsx:321, artifacts/store/src/pages/admin/BrandsPage.tsx:453, artifacts/store/src/components/admin/BulkPriceModal.tsx:47, artifacts/store/src/components/admin/VariantMovementHistoryModal.tsx:62, artifacts/store/src/components/admin/ImageGrid.tsx:176, artifacts/store/src/components/admin/SearchInput.tsx:29

## Problem
Many catalog controls are icon-only with no accessible name. Form labels are not tied to their inputs. The custom modals are plain `div`s with no dialog role, no focus management and no Escape handling. Image reorder works only by mouse drag, and the image delete button is invisible until mouse hover.

## Evidence
- Icon-only controls with no `aria-label`: `ProductsPage.tsx:366-369` (edit link), `:370-373` (delete); `CategoriesPage.tsx:224`, `:227-232`, `:249`, `:252-257` (edit, delete); `ProductFormPage.tsx:244` (remove spec), `:272` (remove image); `VariantMovementHistoryModal.tsx:73` (close); `SearchInput.tsx:37` (clear); `BulkBar.tsx:35` (clear selection).
- Unlabelled checkboxes: `ProductsPage.tsx:293` (select all), `:326` (row).
- Labels not associated with inputs (no `htmlFor`/`id`, input not nested): `ProductFormPage.tsx:321-339` (`F`, `N`, `:213`); `CategoriesPage.tsx:285-296`; `BrandsPage.tsx:470-503`; `ProductVariantManager.tsx:109-131`. `SearchInput.tsx:29-35` has only a placeholder.
- Modals: `BrandsPage.tsx:453-527`, `BulkPriceModal.tsx:47-94` and `VariantMovementHistoryModal.tsx:62-128` render fixed `div`s with no `role="dialog"`, `aria-modal`, `aria-labelledby`, initial focus, focus trap or Escape key.
- `ImageGrid.tsx:176-185`: reorder exists only as `draggable` with drag events. There is no keyboard alternative. `:210-215`: the delete button is `opacity-0 group-hover:opacity-100`, so it stays invisible when focused by keyboard.

## Impact
Screen-reader users hear "button" or "link" with no purpose and cannot tell which field is which. Keyboard users can tab behind open modals, cannot close them with Escape, and cannot reorder images.

## Fix
Add `aria-label={t(...)}` to every icon-only control. Pair labels and inputs (wrap the input in the `label`, or use `useId` with `htmlFor`). Render the three modals with the native `<dialog>` element and `showModal()`, which gives focus trapping and Escape for free (run `modern-web-guidance search "modal dialog"` first, per `artifacts/store/AGENTS.md`). Add move-left/right buttons to `ImageGrid` and show the delete button on `focus-visible` / `group-focus-within`.

## Acceptance
- An axe scan of `/admin/products`, `/admin/products/:id/edit`, `/admin/categories` and `/admin/brands` reports no "button-name", "link-name" or "label" violations.
- Each modal opens with focus inside, traps Tab, and closes on Escape.
- Images can be reordered with the keyboard alone.

## Resolution
- Commit `ec35b00` (with `BulkPriceModal.tsx` and `ProductVariantManager.tsx` already fixed prior to Round D):
  - `ProductsPage.tsx`: added `aria-label` to select-all/row checkboxes and duplicate/edit/delete row controls.
  - `BulkBar.tsx`: added `type="button"` and `aria-label` to clear button.
  - `CategoriesPage.tsx`: associated `F` labels via `useId()` (`htmlFor`/`id`) and added `aria-label` to close/add-sub/edit/delete icon buttons.
  - `ProductFormPage.tsx`: associated description `<textarea>` label via `htmlFor`/`id` and added `aria-label` to spec inputs and remove spec/image buttons.
  - `BrandsPage.tsx` & `VariantMovementHistoryModal.tsx`: rebuilt modals on `@/components/ui/dialog`.
  - `ImageGrid.tsx`: added keyboard move-left/move-right reorder buttons and made reorder/delete controls visible on `group-focus-within` / `focus-visible`.
- Test: `ImageGrid supports keyboard move-right reordering (CAT-022)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
