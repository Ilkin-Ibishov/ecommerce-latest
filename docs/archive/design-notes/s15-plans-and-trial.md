# Design note: slice S15, plans and trial (backend)

Spec: `docs/archive/tasks/s15-plans-and-trial.md`. Status: approved by delegation (owner, 2026-12-13 20:55).

## §1 Catalog
`lib/platform/plan-catalog.ts` holds the plans, the same as `artifacts/store/landing/platform-config.json`
(a unit test keeps them equal): Start 19 AZN, 200 products, 2 staff; Biznes 49, 1000, 5; Pro 99, no product
limit, 15 staff, own domain. Points (1/1/3) are shown, not enforced: v1 has one location. A year costs 10 months.

## §2 Database
Plan state lives in the shared store database, not the control plane, which is not set up (its quota and status
calls stay off while `PLATFORM_QUOTA_URL` and `PLATFORM_STATUS_URL` are unset).
- `store_plan_invoices`: one row per invoice; status open, claimed ("I paid"), paid, void, rejected. Paid rows carry
  `period_start`/`period_end`. One open or claimed row per store (partial unique index). Service role only, RLS on,
  store write guard trigger. Applies to an empty database and to one with rows (new table, no backfill).
- `confirm_plan_invoice(id, actor, now)`: locks the store, places the period (§5), marks paid. ST150 not found,
  ST151 not open or claimed. Service role only. pgTAP: `supabase/tests/s15_plan_invoices.test.sql`.
- `stores.trial_ends_at` (existing) is the trial.

## §3 State
`lib/platform/plan-state.ts` is pure; `plan-io.ts` reads the rows. In order:
1. a paid period covers now: `paid`, the highest such plan is in force;
2. trial not ended: `trial`, Biznes limits, no own domain;
3. "I paid" within 3 days: `awaiting_confirmation`, the chosen plan's limits. The 3 days start at the first claim
   since the last confirmed payment, or at the end of paid time if later, so a new claim after a rejection adds none;
4. no trial and nothing paid: `none`, no limits, keeps an own domain it has (stores made before plans); open,
   void or rejected invoices do not change it;
5. otherwise `paused`: `payment_not_found` (claim lapsed or last decision a rejection), `plan_ended` (something was
   paid before) or `trial_ended`.
Checked when a request runs; nothing is scheduled for the store.

## §4 Limits
`enforceQuota` uses the store's plan when no control plane is set. Products count every product (no hiding yet,
G-S15-1); staff seats count sellers and couriers, not the owner. Refusal: 403 `{reason: "plan_limit", resource,
limit, usage, plan}`. Unreadable plan or count: 503. Adding staff (`POST /admin/users`) and turning a customer into
staff (`PATCH /admin/users/:id/role`) take a seat. Items over a limit after a period switch stay; only new ones are
blocked. Two creates at the same moment can pass one over the limit (#325).

## §5 Choosing and paying
Choose makes an invoice; choosing again voids the open one; a waiting claim blocks a new choice (409). Downgrade is
refused while over the new limits. No proration: a plan starts when the paid time of the same or a higher plan
ends, or at confirmation when there is none (an upgrade); queued lower periods that would overlap move after it,
keeping their length in days. The rest of a lower period in force is not credited (the platform owner can extend it
by hand). A move down from Pro keeps Pro, and its domain, to the end; a Pro renewal goes before a planned move down.
Bank details come from env `PLAN_BANK_DETAILS` (shown as none until set). The platform routes accept a super admin
session or the platform service token, so the owner can confirm before the platform admin screen exists.

## §6 Pause gate
`middlewares/billingGate.ts`: storefront `POST /orders` 503, admin `POST /admin/counter/sales` and
`POST /admin/reservations` 403, all with `reason: "store_paused"`. Fails open if the plan cannot be read.
Everything else stays open. Rejection outside the trial pauses at once.

## §7 Own domain
Owner routes `GET/POST/DELETE /api/admin/domain`, `POST /api/admin/domain/check`, Pro in force only; a `none` store keeps and checks a domain it has but cannot add one.
One apex per store; www is added as a 308 redirect to it. Check: our TXT at `_shop-verify.<apex>`, then Vercel add,
then `GET /v6/domains/{d}/config` for the rank-1 A and CNAME values, Vercel's own TXT when it answers
`verified: false`, then active: the domain becomes primary. Remove: off Vercel, subdomain primary again.
Daily job `POST /platform/domains/expire-due` (service token, step in `purge-due.yml`) removes the domain when Pro
ended more than 3 days ago. Vercel shapes follow its docs; not checked live (no Vercel token here).

## §8 Onboarding checklist
`GET /api/admin/onboarding`: first product, WhatsApp sender, delivery methods (`not_available` until S10), store
live (active and not paused). Read only, nothing stored, no publish action.
