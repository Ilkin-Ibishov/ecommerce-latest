# S12a catalog backend: builder notes

Spec `docs/archive/tasks/s12-catalog-backend.md`, design note `docs/archive/design-notes/s12-catalog-backend.md`,
QA plan `docs/archive/audits/s12-catalog-backend-qa.md`. What is left: `docs/archive/audits/s12-open-items.md`.

## Gaps
None open. Business questions met in the build were decided under the owner's delegation and recorded in
`docs/decisions.md` (2026-12-13, S12a row).

## Blocked
- One category per product and seller product edit wait for #312 (same files); listed as S12b.
- G1 and G4 owner sign-off: covered by the owner's standing delegation of 2026-12-13 20:55.

## Assumptions
- A visible product is one with a price above 0 (the storefront's existing rule).
- A review needs a delivered order of the same store; a line naming a variant of the product counts.
- Existing categories got positions by slug, so the first order matches today's alphabetical menu.

## Not verified
- AC9 (moderation lists, inbox waiting count): the waiting/approved split is checked in pgTAP; the inbox count by
  code review only.
- Admin and storefront screens are not in this slice, so nothing here was checked in a browser.

## Auditor pass (2026-12-13)
No blockers. Fixed in this PR:
- A PATCH that left out the image, parent or names (for example a status toggle) wiped them; it now keeps the
  current values.
- Approving a review directly, without a moderation time, left it in both lists; the trigger now stamps the time
  and, for a signed-in writer, who moderated.
- Deleting a hidden category showed its active subcategories; a promoted subcategory now stays hidden.
- The unique review index could fail on a database holding duplicates; older duplicates are removed first (keep an
  approved one, else the oldest).
- Counts counted a product twice when it was in a main category and its subcategory, one query per category; now
  one query (`category_product_counts`) counts each product once.
- The menu comment said the API leaves out empty categories; it lists them with 0 and the menu screen hides them
  (open item 4).
Screen notes moved to `docs/archive/audits/s12-open-items.md` items 3 and 4.

## Findings for later (not this slice)
- Coupon category scopes (`coupons.scope_ids`) are rewritten on delete, but no code evaluates a category scope yet.
