# Slice S12d: storefront category and review screens

Status: done (merged with this PR). Plan row: `docs/planning/v1-slices.md` S12. Depends on: S12a (#324), S12c
(#329). What is left of S12: `docs/archive/audits/s12-open-items.md`. The shop keeps its current look (owner's rule:
Satio only on the main landing pages; the redesign #283/#284 waits until after v1).

## Purpose
A customer finds products by category the way the owner arranged them, and can review only what they received.

## Rules this slice builds
- `docs/design-notes/categories-and-delivery-methods.md` §2 rule 4 (chips "Hamısı" + subcategories with counts),
  rule 5 (hidden and empty categories are not in the menu), rule 6 (menu and chips in position order), rule 7 (an old
  link redirects to the live one).
- Reviews: only a customer with a delivered order of the product, once (S12a, `customer_can_review`).

## Acceptance criteria
1. Given a main category with subcategories, when its page opens, then chips show "Hamısı" with the whole count and
   each subcategory that has products with its count, in position order; picking one narrows the list (`sub`).
2. Given an old category link, when it opens, then the page shows the category and the address bar has the live link.
3. Given hidden or empty categories, then the Categories page, the home page section and the products filter leave
   them out, also for a signed-in seller (they read `GET /categories`, not the table).
4. Given a guest, then the product page asks them to sign in to review.
5. Given a signed-in customer without a delivered order, or with a review already, then they see why and no form.
6. Given an eligible customer, when they send a review, then they see it waits for approval.

## Tests
`src/__tests__/s12d-storefront-screens.test.ts` (AC1, 2, 3 menu build, 4, 5, 6), `src/__tests__/queries.test.ts`
(breadcrumb tree order), `tests/s12-catalog-reviews.integration.test.ts` (category `product_count` with `sub`).
