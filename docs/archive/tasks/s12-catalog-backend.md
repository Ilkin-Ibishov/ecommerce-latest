# Slice S12a: catalog backend (categories and reviews)

Status: done (merged with this PR). Plan row: `docs/planning/v1-slices.md` S12. Depends on: S2 (roles). The
rest of S12 (screens, product import, one category per product, storefront redesign) is listed in
`docs/archive/audits/s12-open-items.md`.

## Purpose
Owners and sellers keep categories in a manual order, hide and show them, rename their links without breaking old
ones, and delete a category without losing its products. Customers who received a product can review it once; the
review waits until the owner or a seller approves it, and nobody edits its words.

## Rules this slice builds
- Categories: `docs/design-notes/categories-and-delivery-methods.md` §2 rules 1, 3, 4, 5, 6, 7 (old link kept),
  8 (Azerbaijani name), 10 (as built: products stay linked to the moved subcategory), 11.
- Reviews: `docs/rules/10-customers-and-their-data.md` (delivered order, held until approved, never edited).
- Roles: `docs/design-notes/roles-and-permissions.md` §2 rows "categories: create and edit" and "approve or hide
  reviews" (owner and seller); deleting stays with the owner.

## Acceptance criteria
1. Given a new category, when it is saved without a place, then it is last among its siblings.
2. Given the main categories, when a reorder lists each of them once, then the menu follows that order; a list that
   leaves one out or names another store's category is refused.
3. Given a hidden main category, when the storefront (anon key or API) reads categories, then neither it nor its
   subcategories appear and their pages answer 404; store staff still see them in the admin.
4. Given a main category with a subcategory, when its page is opened, then it lists both categories' visible
   products, the subcategory chip shows its count, and `sub` narrows the list to the subcategory.
5. Given a category whose link changed, when the old link is opened, then the API answers 301 to the live link; when
   another category takes the old link, the live link wins.
6. Given a category with products, when the owner deletes it without a target, then it is refused (409); with a
   target, the products move, subcategories become main categories, coupons naming it name the target, and the
   audit row holds the counts.
7. Given a customer without a delivered order with the product, when they post a review, then it is refused (403);
   with one, it is stored held (201); a second review of the same product is refused (409).
8. Given a stored review, when anyone changes its text, rating, author or product, then the database refuses;
   approving or hiding is allowed and records who and when. A new review never starts approved.
9. Given the moderation list, when it is filtered by waiting, approved or hidden, then each review shows in exactly
   one list, and the inbox counts only waiting ones.
10. A signed-in customer cannot insert a review directly with the anon key.

## Out of scope
- Admin and storefront screens for all of the above, the product import change and one category per product
  (S12b, after #312), the storefront redesign (#283, #284, after slice P). See the open items file.

## Owner questions
- None. G1 and G4 sign-off are covered by the owner's standing delegation of 2026-12-13 20:55.
