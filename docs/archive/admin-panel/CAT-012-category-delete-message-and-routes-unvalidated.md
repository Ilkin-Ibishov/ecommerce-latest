# CAT-012: Category delete promises to delete subcategories but promotes them to root; category routes have no validation or audit

Status: fixed
Severity: medium
Type: business
Area: Admin > Categories
Files: artifacts/store/src/pages/admin/CategoriesPage.tsx:109, artifacts/store/src/lib/i18n/messages/en.ts:760, artifacts/api-server/src/routes/admin/categories.ts:6, artifacts/api-server/src/routes/admin/categories.ts:27, supabase/migrations/20261130061537_remote_schema.sql:3377, supabase/migrations/20261130061537_remote_schema.sql:3427

## Problem
Deleting a parent category shows "Delete "{name}" and its {count} subcategory(s)? This cannot be undone." The FK is `ON DELETE SET NULL`, so the subcategories are not deleted. They silently become top-level categories. The delete does, however, cascade-remove every product-to-category link, and the dialog never mentions that. The three category routes also have no Zod validation, check no errors, and write no audit row, unlike the product and brand routes.

## Evidence
- `CategoriesPage.tsx:110-112` uses `deleteConfirmWithSubs`. `en.ts:760` has the "and its {count} subcategory(s)" wording.
- `remote_schema.sql:3377`: `categories_parent_id_fkey ... ON DELETE SET NULL`. `:3427`: `product_categories_category_id_fkey ... ON DELETE CASCADE`.
- `categories.ts:6-31`: no `validate(...)`. `slug`, `parent_id` and `translations` come straight from `req.body`. `:21-23` update and translation replace are unchecked. `:29-30` delete is unchecked and always returns `{ success: true }`. There is no `writeAudit` call in the file, while `products.ts` and `brands-management.ts` audit every write.
- `parent_id` is not checked against cycles or depth. A PATCH can set a category as its own parent, or parent a root under one of its children. The page only renders two levels (`CategoriesPage.tsx:50`).

## Impact
After a delete the owner finds the "deleted" subcategories at the top of the storefront menu, and products lose their category assignment without warning. Category changes leave no audit trail.

## Fix
Decide the intended behaviour. Either delete the subtree explicitly in the route, or keep SET NULL and change the dialog text to say subcategories move to the top level. Add the count of products that will be unlinked. Add a Zod schema (slug format, `parent_id` uuid or null, not equal to `:id`, parent must be a root category), check errors, and call `writeAudit` for create, update and delete.

## Acceptance
- The delete dialog text matches what the database does, and states how many products lose the category.
- PATCH with `parent_id` equal to its own id returns 400.
- Each category create, update and delete writes an audit row.

## Resolution
Fixed 2026-12-06 in Round A (`6975df3`, `2ac6140`). Kept `ON DELETE SET NULL` (preventing accidental deletion of subcategories) and updated `CategoriesPage.tsx` + `az.ts`/`en.ts`/`ru.ts` so the delete dialog states that subcategories move to the top level and includes the `{products}` count queried via `product_categories(count)`. Hardened `artifacts/api-server/src/routes/admin/categories.ts` with `SLUG_REGEX`, `parent_id !== self` / root-only parent / no-children-on-reparent validation, and `writeAudit` on create, update, and delete. Covered by `artifacts/store/src/__tests__/cat-012-categories-api.test.ts` and `artifacts/store/src/__tests__/cat-012-categories-ui.test.ts`.
