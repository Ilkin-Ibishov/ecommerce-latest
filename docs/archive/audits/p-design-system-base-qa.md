# Slice P design system base: QA plan and evidence

Spec: `docs/archive/tasks/p-design-system-base.md`. Design note: `docs/archive/design-notes/p-design-system-base.md`.

| AC | Proof | Where |
|---|---|---|
| 1 money format, "—", tabular, signed and tone | unit + 2 property tests (fast-check) | `src/__tests__/p-format-money.test.ts`, `p-segmented-notice-money.test.ts`; CT "money uses tabular figures" |
| 2 Field labels, describes, invalid, required, keeps caller ids | unit (jsdom) | `src/__tests__/p-form-primitives.test.ts`; CT "clicking a field's label…" |
| 3 checkbox and switch toggle once, disabled does not | unit; CT for Space and label click | `p-form-primitives.test.ts`; `tests/components/Primitives.spec.tsx` |
| 4 radio group, one tab stop, arrows/Home/End skip disabled and wrap | unit; CT for real Tab order | `p-segmented-notice-money.test.ts`; `Primitives.spec.tsx` |
| 5 notice roles by tone, explicit role wins | unit | `p-segmented-notice-money.test.ts` |
| 6 touch ≥ 48 px and 16 px, default 14 px | unit, by class (`min-h-12 text-base`, `text-sm`) | `p-form-primitives.test.ts`, `p-segmented-notice-money.test.ts` |
| 7 existing screens unchanged | diff review: only `badge.tsx` of the old files changes, by two added variants | PR diff |

Red checks (the tests bite): with the `toPrecision(15)` step removed, the 1.005 and -1.005 cases fail; with the
disabled-option skip removed from `SegmentedControl`, the arrow-key test fails. Both restored before commit.

## Evidence (local, 2026-12-13)
- `pnpm test:unit`: 178 files passed (51 new tests after the audit fixes).
- `pnpm run typecheck` and `pnpm run audit:invariants`: passed. Test files are outside `tsc`; the new spec, harness
  and tests were also type-checked with a temporary config that includes them.

## Not verified
- Playwright CT did not run locally (the workspace network blocks the browser download); CI's `test:ct:ci` is the proof.
- AC6 computed pixel sizes: the CT build has no Tailwind (#319), so only the classes are proven.
- Audit: `docs/archive/audits/claude-p-design-system-base-audit.md` (FIX, all 4 findings fixed).
- No screenshot: no screen uses the parts yet, and local browsers are blocked.
- `pnpm test:integration` not run (no API or database is touched).
