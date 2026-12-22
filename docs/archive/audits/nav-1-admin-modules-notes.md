# NAV-1 build notes

Built 2026-12-18 by parallel Sonnet and Haiku sub-agents, each branch audited and merged by the orchestrator, then
two clean-up rounds (DRY/SOLID, test audit). What changed: `git log main..claude/spec-nav-admin-modules-52a3f4`.

## Assumptions
- On a tab's own route the h1 is the module label (the Coupons page heading reads "Customers").
- A URL with a trailing slash now highlights its module (before: nothing).

## Gaps
G-NAV1-1 open (#467). G-NAV1-2 ruled. Both in the design note §7.

## Not verified
Playwright E2E and `api-integration` (CI runs them). No browser check yet: G4 demo.

## Output (on `1fe37014`)
- `pnpm run typecheck`: exit 0.
- `pnpm run audit:invariants`: "All invariant checks passed."
- Unit (`store-unit` + `env-validation`, `--maxWorkers=8`): "Test Files 353 passed (353)", "Tests 2492 passed (2492)", 398.85 s.
