# Design note: M1, design tokens and primitives (#282, epic #288)

Status: approved by delegation (owner, 2026-12-08: decide and continue). Review `docs/business-rules.md` §9 first.

## Goal
Give the storefront and admin one token layer that matches the approved base theme "D", without rewriting pages.
Pages are reskinned later (M2, M3, M4) on top of this.

## Findings in the current code
- `--primary` is both the brand colour and, through 158 `text-primary` uses, a text colour. A yellow store gets
  1.6:1 prices. The design rule is: accent fills, text is ink.
- `Button` default is `bg-primary`. The design wants ink as the primary button and the accent only in campaign blocks.
- Radius is one value (`--radius: .5rem`). Shadows are defined but all transparent.
- Font is Inter, loaded from Google Fonts in `index.html`. Theme settings can override `--app-font-sans`.

## Proposal (small, reversible commits)
1. **Tokens** in `index.css`: `--ink` (= `--foreground`), radius scale 6/10/16 (`--radius-badge|control|card`),
   shadow levels e1/e2/e3 (cards have none by default), tabular numbers utility `.tabular`.
2. **Safe text colour.** `theme-engine.ts` computes `--primary-text`: the primary colour when it has contrast ≥ 4.5 on
   the background, otherwise the ink. New utility `text-brand` uses it. A codemod renames `text-primary` (not
   `-foreground`) to `text-brand`. Result: no store can get unreadable accent text, with no visual change for good colours.
   Pages then switch prices and links to plain ink in M2.
3. **Button**: radius 10, default variant = ink, new `accent` variant = brand fill for campaign blocks. Dense admin sizes
   (`default` 36, `sm` 32) stay; new touch sizes `md` 48 and `xl` 56. (`<Button>` has only 3 call sites; most UI uses raw classes,
   so page reskins, not this component, carry the look.) `Badge` radius 6. `Card` radius 16, no shadow.
4. **Quick wins that do not wait for the reskin:** price in ink on `ProductCard`; installment line hidden by default
   (one constant `INSTALLMENTS_ENABLED`, to become a store setting with #250); the quick-add button always visible on
   touch screens; the developer "connect your database" message only in DEV builds.
5. **Font** to Geologica in a later commit of this PR, only after a check that it renders `ə Ə ğ ı İ ş ç ö ü` in
   the Playwright CT test. Until then Inter stays.

## Not in scope
Page layouts, new features, theme packs, self-hosting fonts (follow-up: privacy and speed).

## Trade-offs
- The codemod is mechanical (158 uses) but touches many files. Mitigation: separate commit, no logic changes,
  `typecheck` and unit tests as the gate.
- Ink buttons change how every admin screen looks before pages are reskinned. Accepted: it is the target look and
  the admin is internal for now.

## Tests
Unit tests for `--primary-text` derivation (property: contrast ≥ 4.5 or equals ink). Playwright CT for Button
sizes and variants. Existing suites must stay green.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: Geologica is on Google Fonts and covers the Azerbaijani letters (the design says so).
- Not verified: visual result in a browser; e2e selectors that may depend on button classes.
