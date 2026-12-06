# CAT-029: Product form has no unsaved-changes guard

Status: fixed
Severity: low
Type: ux
Area: Admin > Products > New / Edit product
Files: artifacts/store/src/pages/admin/ProductFormPage.tsx:169, artifacts/store/src/pages/admin/ProductFormPage.tsx:313

## Problem
The product form holds a lot of input (three language titles and descriptions, specs, categories, prices) in local state. The "Back to products" link, the Cancel link, sidebar navigation, browser back and tab close all discard it without warning. The Categories inline form and the Brands modal behave the same.

## Evidence
- `ProductFormPage.tsx:169` and `:313`: plain `<Link href="/admin/products">`. There is no dirty-state tracking and no `beforeunload` handler anywhere in the file.

## Impact
The owner loses a long multilingual description with one misclick.

## Fix
Track a `dirty` flag (form state differs from the loaded snapshot). While dirty, register a `beforeunload` listener and ask for confirmation via `useConfirm()` before in-app navigation from the Back and Cancel links.

## Acceptance
- Editing a title and clicking Cancel asks for confirmation. Closing the tab shows the browser's leave-page prompt.
- After a successful save, navigation happens without a prompt.

## Resolution
- Commit `ec35b00` (using `useUnsavedChanges` from `b214f65`): `ProductFormPage.tsx` snapshots loaded/initial state, computes `dirty`, registers `beforeunload`, and guards in-app `/admin` navigation via `useUnsavedChanges(dirty)` + `<ConfirmDialog>`. Saving skips the guard (`!saving`).
- Test: `useUnsavedChanges registers beforeunload and confirms discard only when dirty (CNT-019, CAT-029)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
