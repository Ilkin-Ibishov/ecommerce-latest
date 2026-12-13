# Design note: slice P, design system base

Spec: `docs/archive/tasks/p-design-system-base.md`. Status: approved by delegation (owner, 2026-12-13 20:55: "all decisions
yours, every PR approved").

## What exists
M1 (#289) built the token layer in `artifacts/store/src/index.css` and `lib/settings/theme-engine.ts`: ink,
`--primary-text` (accent as text only when it has 4.5:1 contrast), radius 6/10/16, shadows e1–e3, `.tabular`,
ink and accent buttons, Badge and Card radius. That is the "theme" of the P row; nothing in it changes.

## What P adds (all in `artifacts/store/src/components/ui/`, one file each)
| Part | Look taken from | Why the next slices need it |
|---|---|---|
| `Field` | most common label "block text-sm font-medium"; error "text-xs text-destructive" | every form in S6, S12, S15 |
| `Input`, `Textarea`, `NativeSelect` (`input.tsx`) | most common input "px-3 py-2 rounded-lg border border-border bg-background text-sm focus:ring-2 focus:ring-ring"; `sm` = dense table input | same |
| `Checkbox` | native "w-4 h-4" box | bulk selection, settings |
| `Switch` | page editor `ToggleSwitch` (green when on) | store settings (debt allowed, price over standard) |
| `SegmentedControl` | the till's tender selector | S6 payment methods (cash, card, card to card, debt, split) |
| `Notice` | the admin's error box; the amber hint box | sale errors, debt-limit and stock warnings |
| `Money` + `lib/format-money.ts` | "x.toFixed(2) AZN" (77 of 85 uses) | every amount in S6–S8 |
| Badge `success`, `warning` | tinted status pills | paid, low stock, waiting |

Choices:
- **Native controls first** (`<select>`, checkbox): keyboard, screen reader and phone pickers come free; no new
  dependency. A searchable combobox waits until a slice needs one.
- **Switch is `button role="switch"`**, not `<input type="checkbox" switch>`, which only Safari supports
  (modern-web-guidance "switch").
- **`touch` size** (48 px, 16 px text) follows modern-web-guidance "forms" (48 px targets, no iOS zoom under 16 px).
  The default stays 14 px because the owner's desktop admin is dense; the till and phone screens use `touch`.
- **Field passes ids by context**, so any control inside it is labelled and described without prop drilling.
- **SegmentedControl infers its value type from `options`** (`const T`, `NoInfer`), so a page's literal union
  type-checks.

## Existing screens are not moved
Moving 40+ admin files now would change pixels on screens Ilkin asked to keep, and would collide with S3, S4, S12
and S15, which edit those files tonight. Each later slice uses the parts for the screens it builds or touches. A
mechanical sweep, if wanted, is after v1.

## Trade-offs
- Two input looks stay in old screens until they are touched (rounded vs rounded-lg). Accepted: no visual change.
- The focus ring uses `--ring`, which is the store's accent; a pale accent gives a faint ring (as today). Left as
  is to keep the look; recorded as an open item in the notes.

## Tests
Unit (jsdom) for every criterion in `src/__tests__/p-*.test.ts`, including property tests for `formatAzn`.
Playwright CT `tests/components/Primitives.spec.tsx` for real-browser focus, Space, label clicks and computed sizes.
