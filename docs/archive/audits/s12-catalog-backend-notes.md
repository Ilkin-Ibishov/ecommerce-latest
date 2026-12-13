# S12a catalog backend: builder notes

Spec `docs/archive/tasks/s12-catalog-backend.md`, design note `docs/archive/design-notes/s12-catalog-backend.md`,
QA plan `docs/archive/audits/s12-catalog-backend-qa.md`. What is left: `docs/audits/s12-open-items.md`.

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
- AC9 (moderation lists, inbox waiting count) by code review only.
- Admin and storefront screens are not in this slice, so nothing here was checked in a browser.

## Findings for later (not this slice)
- Coupon category scopes (`coupons.scope_ids`) are rewritten on delete, but no code evaluates a category scope yet.
