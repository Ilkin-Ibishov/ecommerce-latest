# Audit: claude/s15-plans-trial
Spec: docs/archive/tasks/s15-plans-and-trial.md   Reviewed: 56213d751a3372dd959e90b1a371a3ea3947a7db   Date: 2026-12-13

## Verdict
BLOCK. A store made before plans existed, which is every store not made through public signup, is paused the
moment its owner presses "choose a plan". Its storefront then answers 503, its till answers 403, and the daily
job takes its own domain away. The pause gate on till sales and reservations can also be bypassed by changing
the letter case of the URL.

## Findings

### 1. A store made before plans existed pauses as soon as it chooses a plan, before it can pay  [severity: blocker]
- Where: artifacts/api-server/src/lib/platform/plan-state.ts:139 (`!store.trial_ends_at && rows.length === 0`),
  falling through to :144-157. Triggered by artifacts/api-server/src/routes/admin/plan.ts:85-86. The domain side is
  artifacts/api-server/src/routes/platform/domains-expire-due.ts:120.
- Failing scenario: take a store with `trial_ends_at = null` (all stores before S15 or made by the control plane;
  the local DB's only store is one) and no invoices. The owner calls `POST /api/admin/plan/choose {plan:"start",
  interval:"monthly"}` and gets 201 with an `open` invoice. Now `rows.length === 1`, the plan is not paid, there is
  no trial and no claim deadline, so `planState` returns `state:"paused", pause_reason:"trial_ended"` with limits
  `{products:1000, staff:5}` and `own_domain.allowed:false`. I reproduced this by calling `planState` directly.
  From that moment:
  - `POST /api/orders` answers 503 `store_paused`.
  - `POST /admin/counter/sales` and `POST /admin/reservations` answer 403.
  - `store-by-host` reports `paused:true`.
  - The next `POST /platform/domains/expire-due` removes the store's own domain, because `domainExpired(false, null)`
    returns true.
  Voiding the invoice does not undo this: a `void` row still counts in `rows.length`, and the state stays paused.
  The owner has done nothing but open the plan page and press a button.
- Invariant or spec clause violated: AC5 says "Stores with no trial and no invoices have no limits and never pause".
  Goal: "keeps selling while the platform owner confirms". Rule 07: "The store stays open up to 3 days while the
  platform owner checks the transfer".

### 2. The pause gate for till sales and reservations is bypassed by URL case  [severity: major]
- Where: artifacts/api-server/src/middlewares/billingGate.ts:14 and :38-39. The check is an exact,
  case-sensitive `Set.has(req.path)`. Express 5 routers match routes case-insensitively by default, and no
  `caseSensitive` option is set anywhere in `src/`.
- Failing scenario: with a paused store, `POST /api/admin/Counter/sales` or `POST /api/ADMIN/reservations` skips
  `adminSaleGate`, because `"/admin/Counter/sales"` is not in the set. Express still routes the request to the real
  `post_counter_sale` or reservation handler. I checked this with the real `adminSaleGate`, using a vitest stub that
  makes `loadPlanState` return paused:
  - `/api/admin/counter/sales` → 403 `store_paused`
  - `/api/admin/Counter/sales` → 200
  - `/api/admin/RESERVATIONS` → 200

  The storefront gate is not affected, because it is a route (`router.post("/orders", …)`) and matches the same way
  the handler does.
- Invariant or spec clause violated: AC6 says "A paused store: … till sales and new reservations 403
  `store_paused`." Rule 07: "A paused store also takes no till sales and no new reservations".

### 3. An upgrade overlaps an already-queued period of the same plan, so paid days are lost  [severity: major]
- Where: supabase/migrations/20261214090100_confirm_plan_invoice.sql:104-105 places a same-rank renewal after
  `max(period_end)`. :111-120 then move only queued periods whose rank is strictly lower (`< v_rank`) out of an
  upgrade's way.
- Failing scenario: I ran this in a rolled-back transaction against the local DB.
  1. Pro is confirmed 2027-01-01, giving Pro [01-01, 02-01].
  2. Business is confirmed 01-02 (a planned move down), giving Business [02-01, 03-01].
  3. Pro is confirmed again 01-03 (the owner changes their mind and renews Pro). It is queued after the Business
     month: Pro [03-01, 04-01].
  4. On 02-11, with Business in force, the owner pays Pro once more. It is an upgrade: Pro [02-11, 03-11].

  The Pro period from step 3 is not moved, so 03-01 to 03-11 is covered twice. The owner paid two Pro months after
  02-11 and gets Pro only until 04-01, so 10 paid days are lost. On top of that, the Pro renewal paid on 01-03 is
  pushed behind the Business month, so the store runs a month on Business (no own domain) right after re-paying Pro.
- Invariant or spec clause violated: AC4 says "an upgrade starts now and moves queued lower periods after it". The
  migration's own claim, "so a paid month is never lost", does not hold here. Nothing guards against two paid
  periods overlapping.

### 4. The own domain keeps working while a lower plan is in force if a future Pro period is queued  [severity: minor]
- Where: artifacts/api-server/src/lib/platform/plan-state.ts:163-166. `lastOwnDomainEnd` takes the largest
  `period_end` of all Pro rows, future ones included. It is used at routes/platform/domains-expire-due.ts:134.
- Failing scenario: take the periods from finding 3, steps 1 to 3 (Pro [01-01, 02-01], Business [02-01, 03-01],
  Pro [03-01, 04-01]). On 02-10 Business is in force and `own_domain.allowed` is false, so
  `/api/admin/domain/check` answers 403. But `lastEnd = 04-01`, so `domainExpired` is false and the job leaves the
  domain live and primary for the whole Business month.
- Invariant or spec clause violated: AC7 says "Own domain: … Pro in force only". Rule 01: "A store that leaves Pro
  keeps its domain to the end of the paid month, then only the subdomain works".

### 5. Repeated "I paid" claims keep an unpaid store open with no limit  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/plan.ts:57-110 and artifacts/api-server/src/lib/platform/plan-state.ts:136.
  No count or cooldown is kept on claims.
- Failing scenario: a paused store chooses a plan and presses "I paid" without paying, which gives
  `awaiting_confirmation` and keeps it open for 3 days. The platform owner rejects, and the store pauses
  (`payment_not_found`). The store at once chooses again (no claim is pending now) and claims again, which gives
  another 3 days open. Each round costs the store nothing.
- Invariant or spec clause violated: Goal says "a store that has not paid pauses". Rule 07: "'I paid' with no
  transfer found after 3 days: the store pauses".

### 6. Choosing your current or a bigger plan is refused when over that plan's limits  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/plan.ts:71-84. The limit check runs for every plan, not only for one
  smaller than the plan in force.
- Failing scenario:
  1. A Pro store with 900 products chooses Business, which is allowed.
  2. During the rest of its Pro month it adds 300 products.
  3. Business starts with 1200 products.
  4. The owner tries to renew Business and gets 409 `over_new_limit`.

  The owner cannot renew the plan they are on. Hiding products does not exist yet (G-S15-1), so the only ways out
  are deleting products or buying Pro.
- Invariant or spec clause violated: AC2 says "A smaller plan is refused (409) while products or staff are over its
  limits."

### 7. A product import refused by the plan limit does not say `plan_limit`  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/products-import.ts:33-35. It returns only `{ error }` and drops the
  `reason`, `resource`, `limit` and `usage` fields that `checkQuota` returned.
- Failing scenario: a Start store with 190 products imports 20 new rows. It gets 403
  `{"error":"Plan limit reached"}` with no `reason:"plan_limit"`, so the admin cannot offer the next plan the way it
  can for single creates.
- Invariant or spec clause violated: AC5 says products "stop at the plan's limit with 403 `plan_limit`". Rule 07:
  "At the limit a dialog offers the next plan".

### 8. Plan limits can be exceeded by requests that run at the same time  [severity: minor]
- Where: artifacts/api-server/src/middlewares/enforceQuota.ts:98-99. The count and the insert are separate
  statements, with no lock or constraint between them. The same applies to the staff seat check in
  routes/admin/users.ts:135-139.
- Failing scenario: a Start store with 199 products sends two `POST /api/admin/products` at once. Both count 199,
  both pass, and the store ends with 201 products. The same works with two `POST /api/admin/users` at a full seat
  count.
- Invariant or spec clause violated: AC5 says "Products and staff seats … stop at the plan's limit".

### 9. With `PLATFORM_QUOTA_URL` set, the S15 plan limits are not applied at all  [severity: minor]
- Where: artifacts/api-server/src/middlewares/enforceQuota.ts:121-126.
- Failing scenario: in a deployment that sets `PLATFORM_QUOTA_URL`:
  - Product limits come from the control plane, not from the store's S15 plan or trial.
  - `staff_seats` is always allowed, so a Start store can add 15 sellers.

  The plan page (`GET /api/admin/plan`) still shows Start's limit of 2 seats.
- Invariant or spec clause violated: AC5 says "Products and staff seats … stop at the plan's limit … Trial gets the
  Biznes limits." The spec makes no exception for this config. This needs a stated decision or an env guard.

### 10. The domain check says "active" when www has no DNS record  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/domain.ts:109-115. Only `apexCfg.misconfigured` is checked.
  `wwwCfg.misconfigured` is read at :102 and then ignored.
- Failing scenario: the owner adds the apex A record but not the www CNAME, then presses Check. The status is
  `active` and the domain becomes primary, but `www.<domain>` does not resolve.
- Invariant or spec clause violated: AC7 says "Apex plus www redirected".

### 11. Stores made before plans existed may add an own domain  [severity: minor]
- Where: artifacts/api-server/src/lib/platform/plan-state.ts:141 (`own_domain: { allowed: true }` for state
  `none`).
- Failing scenario: a store with no trial and no invoice calls `POST /api/admin/domain` and gets 201. It can then
  connect a domain without ever being on Pro. Combined with finding 1, that domain is removed by the job once the
  store chooses any plan.
- Invariant or spec clause violated: AC7 says "Own domain … Pro in force only". Rule 01 says "Own domain: in v1, Pro
  plan only (not Start, Biznes or the free trial)". The `decisions.md` row for S15 grants no own domain to such
  stores. It speaks only of limits.

### 12. Two "add domain" requests at once leave a store with two own-domain rows  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/domain.ts:59-63. The check-then-insert is not protected by a
  constraint: `store_domains` has unique `lower(hostname)` and one primary per store, but nothing limits a store to
  one row with a verify token.
- Failing scenario: a double submit of `POST /api/admin/domain` with `a.az` and `b.az` inserts both. `findOwnDomain`
  shows only the older row, so the owner cannot see or remove `b.az`, and no other store can claim `b.az`.
- Invariant or spec clause violated: design comment in own-domain.ts: "one apex per store".

## Checked and found sound
- `store_plan_invoices` setup:
  - A unique partial index allows one pending invoice per store (`open` or `claimed`).
  - CHECK constraints: a `paid` row must have a period, and a period must have a status.
  - RLS is on, with no anon or authenticated grants.
  - The store-id-immutable trigger and the store_api write guard are attached.
  - `confirm_plan_invoice` can be executed only by service_role.
- Concurrency of confirm, reject, claim and void on one invoice:
  - Confirm locks the store row and then the invoice row.
  - Reject, claim and void are single UPDATEs filtered on status, so a concurrent loser re-evaluates and matches
    nothing (409).
  - Choose racing a claim ends in 23505, which maps to 409 `invoice_pending`.
  - Two confirms of different invoices for one store cannot happen, because of the pending index.
- Period placement in the simple cases holds: a first plan starts now; a renewal starts at the end of paid time; an
  upgrade over an in-force lower plan starts now and moves queued lower periods by an equal shift; a downgrade
  starts at the last paid end.
- The plan-state ordering holds: paid beats trial, which beats awaiting (3 days from `claimed_at`); a rejection
  during trial or paid time does not pause. The highest plan covering the moment matches the SQL `v_cur_plan`.
- Tenant isolation: every new store query filters by `store_id`, including:
  - `loadStorePlan`, `countPlanUsage`, `voidOpenInvoice`, `createInvoice`, `claimInvoice` (store id plus invoice id);
  - `findOwnDomain`, `insertOwnDomain`, `setPrimary`, `removeOwnDomain`, `subdomainRowId`.

  Confirm, reject and list are platform-wide by design, behind the guard.
- `superAdminOrService` guard: the header path goes to `requireServiceCredential` (constant-time). Otherwise
  `requireSuperAdmin` runs. A bearer token holding the scheduler secret without the header falls to the
  super-admin check and is refused.
- `/platform/domains/expire-due` is service-token only. The workflow step runs with `if: always()`.
- Storefront gate:
  - It runs before `ordersRouter` on `POST /orders` and fails open on read errors (as documented).
  - `placeOrder` has no other caller.
  - `post-pending`, void, release and fulfil of existing sales or reservations stay open.
  - Non-sale admin writes are not blocked: the gate is POST-only, matches exact paths, and strips a trailing slash.
- `/admin/trial` now reads through the platform helper (AC9).
- Staff seat checks:
  - The POST check runs after input validation.
  - PATCH counts only customer → staff/courier.
  - admin demotion is refused earlier.
  - The `already_staff` path returns before taking a seat.
- Not a finding, but worth knowing: paying during the trial starts the paid period at once, which drops the rest of
  the trial and swaps the Biznes trial limits for the chosen plan's. No rule says otherwise.

## Checks run
typecheck: pass (libs, scripts, supabase-types, store, api-server)   tests: `pnpm test:unit` 180 files, 1390 tests
passed   audit:invariants: all invariant checks passed

pgTAP: `supabase/tests/s15_plan_invoices.test.sql` 18/18 ok. Other scenarios were run on the local DB inside
`BEGIN … ROLLBACK`, and pure-function and gate scenarios with throwaway vitest files under `/tmp`. None was added
to the repo.

The integration tier was not run (it runs in CI). Following the auditor rules, the design note and the notes file
were not opened. One line of the design note, about `PLATFORM_QUOTA_URL`, showed up in a repo-wide grep result.
No finding relies on it.
