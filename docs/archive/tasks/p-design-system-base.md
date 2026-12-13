# Slice P: design system base

Status: done (merged with the P PR)
Plan row: `docs/planning/v1-slices.md` P. Depends on: S0. Unblocks: S6, S12, S15 (they build new screens on it).

## Purpose
The next slices add many new form screens: till payments (S6), catalog and reviews (S12), plans and onboarding (S15).
Today every screen hand-writes its inputs, labels, error boxes and amounts: about 25 different input class strings,
85 `toFixed(2)` amounts in two forms ("AZN" 77 times, "₼" 8 times), labels not tied to their inputs, and two
role="switch" copies. P gives those slices one set of base parts so new screens look like today's screens and are
usable by keyboard and screen reader. The token layer itself (ink, readable accent text, radius 6/10/16, shadows,
tabular figures) was built in M1 (#289) and stays as it is.

## Rules this slice builds
- §9 base theme D as built in M1; text and prices are ink; the accent fills, never colours text.
- Owner, 2026-12-13 (`docs/decisions.md`): only the platform landing and legal pages carry Satio; shop screens keep
  their current look. So P adds no Satio token and changes no existing screen.

## Out of scope
- Moving existing screens to the new parts (each slice moves the screens it touches; see design note).
- Satio tokens, a new font (Geologica), dark-mode redesign, a select/combobox library.

## Acceptance criteria
1. Given an amount as a number or a numeric string, when it is shown with `formatAzn` or `<Money>`, then it reads
   "12.50 AZN" with two decimals, rounded half away from zero on the qəpik, never "-0.00" and never "NaN"; a missing
   or non-numeric value shows "—"; `<Money>` uses tabular figures, and `signed`/`tone="auto"` mark gains and losses.
2. Given a `<Field>` with a label, hint and error around an `<Input>`, `<Textarea>` or `<NativeSelect>`, then the
   label names the control, the hint and error are its description, an error sets `aria-invalid`, `required` reaches
   the control, and a caller's own `id` and `aria-describedby` are kept.
3. Given a `<Checkbox>` or `<Switch>`, when it is clicked (also on its label) or pressed with Space, then it toggles
   once and reports its state (`indeterminate`, `aria-checked`); disabled ones do not toggle.
4. Given a `<SegmentedControl>`, then it is a named radio group with one tab stop (the selected option, else the first
   enabled one); arrow keys, Home and End move and select, skipping disabled options and wrapping.
5. Given a `<Notice>`, then danger is announced as an alert and the other tones as status, unless a role is passed.
6. Given the `touch` size, then inputs and segmented options are at least 48 px tall with 16 px text; the default
   size keeps today's admin size (14 px).
7. Given any existing screen, then it renders as before: no existing component's default classes change (Badge only
   gains the new `success` and `warning` variants).
