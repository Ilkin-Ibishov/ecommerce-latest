# Slice S12b: one category per product, import categories

Status: done (merged with this PR). Plan row: `docs/planning/v1-slices.md` S12. Depends on: S12a (#324), S3
(#312, product import cost rule). What is left of S12: `docs/archive/audits/s12-open-items.md`.

## Purpose
Every product sits in one place in the catalog, so category pages, counts and the dashboard agree, and an import
file can place a product under a subcategory.

## Rules this slice builds
- `docs/design-notes/categories-and-delivery-methods.md` §2 rule 2 (one category, main or sub; the form and the
  import require it) and rule 12 (`Main > Sub`; several in one cell: the first is used and the row warns).
- Kept: the import refuses a new item without a cost, and 0 needs the "pulsuz" tick (S3).

## Acceptance criteria
1. Given a product with a category, when a second link is written, then the database refuses it; moving the
   product to another category works.
2. Given products linked to several categories, when the migration runs, then each keeps one: a subcategory before a
   main category, then the lower position, then the slug.
3. Given a product save with two category ids, then the API answers 400.
4. Given the product form, when a product without a category is saved, then the form asks for one; it offers one
   choice, not several.
5. Given an import row `Geyim > Köynəklər`, when applied, then the product is in the subcategory, created under the
   main category when missing; `A > B > C` is refused.
6. Given an import cell `İçkilər | Qida`, then the row uses `İçkilər` and carries a warning the preview shows.
7. Given a new product row without a category, then the row is refused; an existing product's row without one keeps
   its category.

## Tests
`supabase/tests/s12b_one_category.test.sql` (AC1), `tests/unit/product-import.test.ts` (AC5 parsing, 6, 7),
store unit tests for the product form (AC4) and `cat-products-write-api.test.ts` (AC3). AC2 by code review and the
full local rebuild.
