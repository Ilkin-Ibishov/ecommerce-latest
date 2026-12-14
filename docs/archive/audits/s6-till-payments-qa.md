# Slice S6 till payments: QA plan

Spec `docs/archive/tasks/s6-till-payments.md`. One row per acceptance criterion group.

| # | Check | Where |
|---|---|---|
| 1-3 | Payment legs: methods, once each, 2 decimals, no 0 leg, sum = total; header method or `split`; legacy `payment_method` | pgTAP `s6_till_payments.test.sql`; integration `s6-till-payments` (split); unit `s6-till-payments.test.ts` (till legs in qəpik) |
| 4-5 | Debt needs a till customer of the store; phone format and one customer per phone | pgTAP (ST085, constraints); integration (debt + repay) |
| 6-11 | Seller debt limit, own limit, limit 0 (ST091), overdue, store cap; owner never held | pgTAP AC 6-11 |
| 12 | Held sale: no stock, no debt; owner approves (stock + debt) or voids; seller withdraws own held sale | pgTAP AC 9, 20; integration (held, withdraw, approve); panel test (Withdraw button) |
| 13-15 | Repayment, write-off (owner, with reason), balance never below 0, append-only entries | pgTAP (ST086, ST088, ST089, ST090) |
| 16 | Void of a debt sale refused when repayments would pass the debt | pgTAP (ST087) |
| 17-19 | Seller discount limit, raise refused past the setting, below cost held | pgTAP AC 17-19; integration (discount hold, raise refusal) |
| 20-21 | Settings: defaults, owner-only save, audit old/new; limit change logged | integration (settings 403 for staff, limit audit) |
| UI | Five choices, split holds Complete until it adds up, debt asks for a customer | `artifacts/store/src/__tests__/s6-till-panel.test.ts` |
| all | Every new admin route has a guard row and is in OpenAPI | `tests/admin-route-guards.test.ts`, `tests/admin-routes.test.ts`, `audit:invariants` |
| RLS | New tables store-scoped; readers take the request's store only | pgTAP (store isolation), `tenant_isolation` suite through `db:rebuild` |
| Audit | Owner reversal once with a reason (M1), limit 0 at approval (M3), till count on a held sale (m1), cap warning (m5), one phone form (m7), Reverse button rules | pgTAP "M1", "M3", "m1"; integration (reverse 400/403/201/409); unit `till-phone.test.ts`, `s6-till-payments.test.ts` (overCap), `s6-debt-entries.test.ts` |
