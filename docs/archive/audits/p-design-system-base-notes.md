# Slice P design system base: builder notes

Spec `docs/archive/tasks/p-design-system-base.md`, design note `docs/archive/design-notes/p-design-system-base.md`, QA plan
`docs/archive/audits/p-design-system-base-qa.md`.

## Gaps
### G-P-1: does P bring the Satio palette or Geologica to the shop screens?   status: ruled
- Found at: plan row P ("Satio tokens"), bible §9 ("one font family (Geologica)").
- Blocks this slice: no
- Ruling: no. Owner 2026-12-13: shop screens keep their current look; Satio is for landing and legal pages only.
  The font stays Inter. §9 and `docs/decisions.md` updated in this PR.

## Blocked
- Nothing. G1 and G4 owner sign-off were delegated by the owner on 2026-12-13 20:55.

## Assumptions
- "Current look" means the classes the most screens use today; where screens differ (rounded vs rounded-lg inputs),
  the parts take the most common one and old screens keep theirs until a slice touches them.
- Amounts in the admin read "12.50 AZN" (77 of 85 uses); the 8 "₼" uses are left as they are.

## Not verified
- Playwright CT and screenshots: CI only (workspace network blocks browser downloads).

## Open items (not this slice)
- The focus ring is the store accent (`--ring`); a pale accent gives a faint ring, as on every screen today.
  Recorded in `docs/rules/09-design.md` as open (O) and issue #320. A fix changes the look, so it waits for the owner.
- The Playwright CT build compiles no Tailwind, so no CT test can check sizes or colours: issue #319.
- Old screens still hand-write inputs and amounts; each slice moves the screens it touches (design note).
