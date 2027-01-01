# Slice S12c: category and review admin screens

Status: done (merged with this PR). Plan row: `docs/planning/v1-slices.md` S12. Depends on: S12a (#324), S12b
(#327). What is left of S12: `docs/archive/audits/s12-open-items.md`.

## Purpose
The owner can run the catalog from the admin without help: order, hide, rename and delete categories without losing
products, and moderate reviews. A seller sees the reviews that wait for approval.

## Rules this slice builds
- `docs/design-notes/categories-and-delivery-methods.md` §2 rule 4 (totals include subcategories), rule 5
  (Aktiv/Gizli), rule 6 (position order), rule 8 (AZ name required, missing translations flagged), rule 9 (800×800
  square image, a warning), rule 11 (delete moves products to a chosen category).
- Roles table: approving and hiding reviews is open to sellers; deleting a review is owner-only.
- Order uses up/down arrows, not drag (`docs/decisions.md`, 2026-12-13).

## Acceptance criteria
1. Given categories with positions, when the page opens, then they are listed by position, each with its product count
   (a main category counts its subcategories) and an Aktiv/Gizli badge.
2. Given a category, when the owner presses "move up", then the API receives the full sibling list in the new order.
3. Given a hidden category, when the owner presses "show", then the API receives `is_active: true`.
4. Given a category with products, when the owner deletes it, then the dialog asks where the products go and sends
   `move_to`; the confirm button stays off until a target is picked.
5. Given a category without a Russian or English name, then its row says which names are missing.
6. Given products without a category, then the page shows how many.
7. Given a subcategory, then the product form shows it as `Main > Sub`.
8. Given a waiting review, when a seller opens Reviews, then it lists with its product and author, and the seller can
   approve or hide it but not delete it; the hidden tab lists hidden reviews only.
9. Given a search text, then `GET /admin/comments?q=` lists only reviews containing it.

## Tests
`src/__tests__/cat-012-categories-ui.test.ts` (AC1–5), `src/__tests__/s12c-admin-screens.test.ts` (AC7, 8),
`src/__tests__/cnt-wave2b-medium.test.ts` and `cnt-020-shl-004-error-states.test.ts` (review errors),
`tests/s12-catalog-reviews.integration.test.ts` "S12c" (AC8 seller read, AC9).
AC6 is a count read with no branching (`categories/useUncategorizedCount.ts`).
