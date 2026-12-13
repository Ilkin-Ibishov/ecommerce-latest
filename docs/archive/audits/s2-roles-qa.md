# S2 roles: QA plan

Spec: `docs/archive/tasks/s2-roles.md`. Design note: `docs/archive/design-notes/s2-roles.md`.

| AC | Proof | Where |
|---|---|---|
| 1 courier role and audit row | pgTAP | `supabase/tests/s2_roles.test.sql` |
| 2 one owner (ST044), first owner accepted | pgTAP | same |
| 3 owner keeps owner role (ST043) | pgTAP; API maps to 403 | same; `api-server/tests/admin-users.test.ts` |
| 4 no cost rows for seller and courier; no stock rows for courier | pgTAP with `request.jwt.claims` | `supabase/tests/s2_roles.test.sql` |
| 5 courier gets 403 on admin routes | integration | `api-server/tests/s2-roles.integration.test.ts` |
| 6 every admin route's guard matches the table | unit, walks the router stacks | `api-server/tests/admin-route-guards.test.ts` + `route-guard-table.ts` |
| 7 add courier by phone; `admin` refused | unit + integration | `admin-users.test.ts`; `s2-roles.integration.test.ts` |
| 8 no cost keys in seller JSON | integration, deep key scan `/cost|margin|profit|capital/i` | `s2-roles.integration.test.ts` |
| 9 role choices and courier badge | code review of `UserRoleControl.tsx`, `AddStaffModal.tsx` | not verified by a screenshot |
| 10 courier screen in the admin | code review of `AuthScreens.tsx`, `useAdminSession.ts` | not verified by a screenshot |
| 11 seller sees own till sales only; money routes owner only | integration; route-guard table `MONEY_ROUTES` | `s2-roles.integration.test.ts`; `admin-route-guards.test.ts` |

Negative controls: the seller still reads a goods receipt (stock work kept); the owner's receipt detail still has
cost keys (the scan is not passing on an empty answer); the owner still sees another cashier's sale.
