# CAT-028: Categories list is ordered by random UUID, and the row fragments have no React key

Status: fixed
Severity: low
Type: bug
Area: Admin > Categories, Product form categories, Category filter
Files: artifacts/store/src/pages/admin/CategoriesPage.tsx:52, artifacts/store/src/pages/admin/CategoriesPage.tsx:200, artifacts/store/src/pages/admin/ProductFormPage.tsx:48, artifacts/store/src/components/admin/CategoryFilter.tsx:21, supabase/migrations/20261130061537_remote_schema.sql:111

## Problem
Categories are sorted with `.order("id")`. `id` is `gen_random_uuid()`, so the order is effectively random and unrelated to name or creation time. This applies on the Categories page, in the product form's category checkboxes, and in the category filter. On the Categories page, each root category renders an unkeyed fragment `<>`, with the `key` placed on the inner `<tr>`, which React warns about and reconciles incorrectly when rows change.

## Evidence
- `remote_schema.sql:111`: `"id" uuid NOT NULL DEFAULT gen_random_uuid()`. There is no sort column on `categories`.
- `CategoriesPage.tsx:52`, `ProductFormPage.tsx:48`, `CategoryFilter.tsx:21`: `.order("id")`.
- `CategoriesPage.tsx:200`: `return (<> <tr key={cat.id} ...>` inside `categories.map`.

## Impact
The owner cannot find a category in a long, unordered list. New categories appear in arbitrary positions.

## Fix
Order by the translated title client-side (or by `slug`/`created_at` server-side). Replace `<>` with `<Fragment key={cat.id}>`.

## Acceptance
- All three category lists appear in alphabetical order of the displayed title.
- No React "unique key" warning on `/admin/categories`.

## Resolution
- `<Fragment key={cat.id}>` was already present in `CategoriesPage.tsx`.
- Replaced `.order("id")` with `.order("slug")` + alphabetical sort by translated title in `CategoriesPage.tsx`, `CategoryFilter.tsx`, and `ProductFormPage.tsx`.
