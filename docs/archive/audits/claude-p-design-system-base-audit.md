# Audit: claude/p-design-system-base
Spec: docs/archive/tasks/p-design-system-base.md   Reviewed: 3368f9f55718dff598f7c47b790b579e6aee47e1   Date: 2026-12-13

## Verdict
FIX — the parts themselves are sound, but one of the new Playwright component tests cannot pass in CI (the CT build has no Tailwind), which turns the CI job red and skips the integration steps that follow it in the same job; two smaller wiring defects should be fixed with it.

## Findings

### 1. The "touch controls are at least 48 px" CT test fails in CI: the component-test build compiles no Tailwind utilities  [severity: blocker]
- Where: artifacts/store/tests/components/Primitives.spec.tsx:32-44, together with artifacts/store/playwright-ct.config.ts:6-15 and playwright/index.tsx (`import "../src/index.css"`)
- Failing scenario: Playwright CT 1.60 builds with `configFile: false` and only the plugins in `ctViteConfig`
  (node_modules/@playwright/experimental-ct-core/lib/viteUtils.js:70-118). `ctViteConfig` has no `@tailwindcss/vite`
  and there is no PostCSS config, so `@import "tailwindcss"` in src/index.css is pulled in raw: preflight and the
  hand-written `.tabular` rule arrive, but `@tailwind utilities` is never expanded. I reproduced the exact CT build
  config with Vite's API (outside the repo): the output CSS contains `.tabular{font-variant-numeric:tabular-nums}`
  and a literal `@tailwind`, and zero occurrences of `min-h-12` or `rounded-lg`. In Chromium the "Tendered" input
  therefore has no `min-h-12`/`py-2` and its bounding box is ~20-25 px, so
  `expect(touchBox?.height).toBeGreaterThanOrEqual(48)` fails (the radio and the "Dense" 14px assertion would fail
  too: with preflight's `font: inherit` the dense input computes 16px, not 14px).
  `.github/workflows/test.yml:113` runs `test:ct:ci` as a plain step, so the job fails and the "Start local Supabase
  stack" / integration steps after it never run. The other four CT tests in the file do not depend on utility
  classes and should pass (the money test passes only because `.tabular` is plain CSS).
- Spec clause: AC6 "inputs and segmented options are at least 48 px tall with 16 px text" — the only browser
  proof of it cannot pass. (Fix is either adding `tailwindcss()` to `ctViteConfig.plugins` together with `react()`
  — note CT only adds its own React plugin when `plugins` is empty — or dropping the computed-size test.)

### 2. An `id` on the control inside a `<Field>` disconnects the label  [severity: major]
- Where: artifacts/store/src/components/ui/field.tsx:44 (`id: props.id ?? field?.id`) vs field.tsx:65,74 (`htmlFor={controlId}`)
- Failing scenario: `<Field label="Qty" hint="Units"><Input id="qty-input" /></Field>` (the habitual shadcn
  pattern of putting the id on the input). Rendered markup (checked with react-dom/server):
  `<label for="field-«R0»">Qty</label><input id="qty-input" aria-describedby="field-«R0»-hint" …>`. The label
  points at no element, `getByLabelText("Qty")` finds nothing, clicking the label does not focus the input and a
  screen reader announces an unnamed text box. The hint stays wired, which hides the break. The unit test only
  covers `id` passed to `Field`, not to the control.
- Spec clause: AC2 "the label names the control … and a caller's own `id` … [is] kept". Keeping the caller's id
  must also move the label's `htmlFor` (or the control's id must not be overridable inside a Field).

### 3. Checkbox loses its indeterminate dash after a click that the parent does not accept  [severity: minor]
- Where: artifacts/store/src/components/ui/checkbox.tsx:19-21 (`useEffect(..., [indeterminate])`)
- Failing scenario: a select-all box `<Checkbox label="Select all" checked={false} indeterminate onChange={() => {}} />`
  whose handler ignores the click (e.g. while a bulk action is pending, or a handler that opens a confirm first).
  The browser clears `el.indeterminate` on click; React restores `checked=false`, but the effect does not re-run
  because `indeterminate` is still `true`, so the box now shows empty (and reports `aria-checked="false"`) while the
  prop says "some selected". Running the effect on every render (no dependency list) fixes it.
- Spec clause: AC3 "reports its state (`indeterminate`, …)".

### 4. formatAzn accepts hex, binary and exponent strings as amounts  [severity: minor]
- Where: artifacts/store/src/lib/format-money.ts:15 (`Number(value)`)
- Failing scenario (run against the branch): `formatAzn("0x10")` → "16.00 AZN", `formatAzn("0b11")` → "3.00 AZN",
  `formatAzn("1e3")` → "1000.00 AZN". If a later till screen shows a live total/change from the typed text of an
  input (hardware keyboard, not the decimal keypad), "0x10" shows a real-looking amount instead of "—".
  Postgres `numeric` never produces these, so this only matters for user-typed strings.
- Spec clause: AC1 "a missing or non-numeric value shows '—'".

## Checked and found sound
- formatAzn rounding: half away from zero on the qəpik with the `toPrecision(15)` pre-step — 1.005, 1.255, 2.675,
  8.345, 10.005, 0.285, -1.005 round up correctly; 1.0049999999 stays 1.00; -0.004 / -0 / "-0.001" give "0.00 AZN"
  (no "-0.00"); null, undefined, "", "   ", "abc", NaN, ±Infinity, "Infinity", "1,50" give "—". The property tests
  hold. Overflow only past ~1e13 AZN (not a real amount).
- Money: no "+" or tone on amounts that round to 0.00; default tone keeps ink; `tabular` class exists in index.css.
- SegmentedControl vs the WAI-ARIA radio group pattern: one tab stop (selected, else first enabled; none when the
  whole group is disabled), arrows/Home/End move focus and select, disabled options skipped, wrap-around, Space
  selects via button click, `aria-checked` on every radio, named `radiogroup`. Focus moves before `onValueChange`,
  and after the re-render the new option is the tab stop, so the next Tab leaves the group. No stale-ref issue.
- Switch: `<button role="switch">` with `aria-checked`; the visible `<label for>` is a sibling (not a wrapper), so
  a label click activates the button once (button is a labelable element) — no double toggle; disabled does not
  toggle; caller `onClick` can `preventDefault` the toggle; hooks are called before the early return.
- Field/Input/Textarea/NativeSelect: label/hint/error ids, `aria-describedby` keeps caller ids after the Field's,
  empty error is no error, `required` reaches the control, explicit `aria-invalid`/`required` win; `size` is not
  leaked to the DOM; refs forwarded.
- Notice: danger → alert, others → status, explicit `role` (also `undefined`) wins.
- Tailwind v4 classes: `aria-[invalid=true]:` and stacked `aria-[invalid=true]:focus:` are valid; the invalid ring
  wins by specificity; `cursor-[inherit]`, `min-h-12` (`--spacing: 0.25rem` → 48 px), `min-h-16` valid;
  tailwind-merge 3.5 resolves `text-sm`→`text-base` and `min-h-12`→`min-h-16` as intended.
- Playwright CT selectors: "Card"/"Cash"/"Debt"/"before"/"Allow debt"/"Tendered"/"Dense" are each unique in the
  harness under substring, case-insensitive matching; focus order in test 1 is correct.
- AC7: no existing file imports the new parts (only the new files and tests do); all new `ui/` files are added, none
  replaced; `badge.tsx` only gains `success`/`warning`, default variant unchanged; `ToggleSwitch` untouched.

## Checks run
typecheck: pass (all 4 workspace projects, exit 0)   tests: `pnpm test:unit` 178 files / 1357 tests passed (incl. the 3 new p-* files)   audit:invariants: all 13 checks ok, 0 new
Playwright CT and e2e: not run — browser downloads are blocked here. Finding 1 comes from reproducing the CT Vite
build, not from a browser run. The integration tier runs in CI and was not run.

## Resolution (PM, after the audit)
1. Fixed: the computed-size CT test is removed; touch and default sizes are checked by class in the unit tests.
   The missing Tailwind in the CT build is issue #319.
2. Fixed: a control's own `id` inside a `Field` is reported to the Field, and the label points at it (test added).
3. Fixed: the checkbox puts the dash back after a click while `indeterminate` is still true (test added).
4. Fixed: `formatAzn` takes only plain decimal strings; "0x10", "0b11", "1e3" show "—" (cases added).
Each fix was checked red first (the new test fails without it).
