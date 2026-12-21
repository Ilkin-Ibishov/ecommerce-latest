# Slice S15 plans and trial: QA plan

Spec `docs/archive/tasks/s15-plans-and-trial.md`. One row per acceptance criterion.

| # | Check | Where |
|---|---|---|
| 1 | Catalog equals the landing plans; year = 10 months | `tests/unit/plan-state.test.ts` |
| 2, 3 | Choose, re-choose, claim; one pending invoice | pgTAP `s15_plan_invoices.test.sql` (index, checks); route 409 paths by review |
| 4 | Confirm places periods: first, renewal, upgrade moves queued, downgrade after; reject | pgTAP `s15_plan_invoices.test.sql` |
| 5 | State machine: none, trial, awaiting, paused reasons, highest plan, limits | `tests/unit/plan-state.test.ts` |
| 5 | Control-plane quota path unchanged | `tests/enforce-quota.test.ts` |
| 6 | Pause gate paths | review; integration in CI |
| 7 | Vercel parsing, www redirect body, expiry grace | `tests/unit/own-domain.test.ts` |
| 8 | Checklist steps | `tests/unit/own-domain.test.ts` |
| all | Every new admin route has a guard row and is in OpenAPI | `tests/admin-route-guards.test.ts`, `tests/admin-routes.test.ts`, `audit:invariants` |
| RLS | New table service-only, write guard | pgTAP `tenant_isolation_catalog.test.sql`, `s15_plan_invoices.test.sql` |
