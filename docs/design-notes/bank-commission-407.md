# Design note: bank commission per terminal and installment term (#407)

A store today has one bank commission rate, and the money page estimates card commission at today's rate. Issue #407
replaces that with a rate per POS terminal and per installment plan (bank + term), kept on each payment, plus
installment card sales at the till. Ilkin approved the rules (BR-1 to BR-19), the usability fixes (U1 to U7) and the
desktop and mobile designs on 2026-12-21. This note is how to build them. **Status: proposal, waiting for review.
No code until it is approved.** Ilkin agreed with the proposals on 2026-12-21 and left the four open questions to
Claude; the answers are in §11.

Sources: issue #407 (rules, edge cases, acceptance criteria), its technical spec comment, the designs
(https://claude.ai/artifact/KjPznw7DDQXusa6sC4XJDs) and the PO/BA analysis (linked in the issue). Names marked *new*
do not exist yet; every other name below was read in the file named next to it on `main` 6262227.

## 1. What exists today

| Piece | Where | What it does |
|---|---|---|
| `bank_settings.commission_pct` (0–10) | `20261216120100_s8_bank_tables.sql` | One rate per store. |
| `set_bank_commission(p_pct, p_session_user)` | `20261221110000_rbac_money_functions.sql` | Owner only (`perm:OWNER`, `RB002`); `PUT /admin/bank/settings`. |
| `bank_money_items(store)` | `20261216120300_s8_bank_functions.sql` | Card and kartdan karta money from 7 sources: till legs, courier, deposits, debt repaid, pickup, return refunds (negative), order transfers. |
| `money_summary` | `20261221110000_rbac_money_functions.sql` | Estimate = (card money of a day − what payouts took) × **current** rate. A rate change rewrites past estimates. |
| `record_bank_payout(p_days, p_received, …)` | same | One payout covers whole days of the store's card money; commission = card total − received. |
| `bank_payout_days(store)` | `20261216120300_s8_bank_functions.sql` | A payout's commission split over its days. |
| `counter_sale_payments` | `20261130061537_remote_schema.sql` | PK `(sale_id, method)`; FK `(store_id, method)` → `payment_methods(store_id, code)` (per store since `20261206130200`). |
| `post_counter_sale` | `20261221110300_rbac_counter_sale_functions.sql` | Lines must sum to `total_amount`, payments must sum to it. |
| Store payment methods | `20261214160000_s6_payment_methods.sql`, `DEFAULT_PAYMENT_METHODS` in `artifacts/api-server/src/lib/platform/provision.ts` | cash, card, card_to_card, debt per store. |

Highest error code in use: `ST205`. This note takes `ST206`–`ST208`.

## 2. Choices this note makes (owner and architect can overrule)

| Question | Proposal | Alternative and trade-off |
|---|---|---|
| Where the rate lives on a payment (BR-12) | Three columns on each payment row: `commission_pct`, `commission_fixed`, `commission_est`, plus `channel_id`. | Look the rate up by time from the append-only rate table: fewer columns, but every report joins the history and a bad rate row silently changes past estimates. Snapshot keeps BR-12 literal and reports are plain sums. |
| Which lines an installment leg pays (BR-10) | Payments stay unlinked to lines (as today). A term is allowed when the net total of lines whose limit is ≥ that term covers the leg (before markup). | Link legs to lines: exact, but changes the till's payment model and S11 refunds. Not needed for the approved screens. |
| Installment limit on product or variant (BR-7) | Product (`products.installment_max_months`, *new*). | Variant: finer, rarely needed, more import columns. |
| Where installment is sold | Till only in v1. Pickup, deposit, courier and debt repaid take **card** with a terminal (BR-9, BR-14). | Installment everywhere: four more write paths and screens with no approved design. |
| Markup (BR-11) | `counter_sale_payments.markup_amount` (*new*) on the installment leg; `total_amount` = lines + markup. | A fake sale line: breaks margin and stock code that reads lines. |
| Multi-term form (U1) | One owner function creates all rows of the form in one transaction. | A POST per row from the client: half-saved forms on a network error. |
| Payout day suggestion (U7) | Client side, from the per-channel card days `GET /admin/bank` already returns. | A server endpoint: same logic, one more route. |
| One store default for installments | `bank_settings.installment_default_months` (*new*, NULL = no installments). | A new settings table: one more table for one value. |

## 3. Data model (*new* unless said)

- `payment_channels`: `id`, `store_id`, `kind` (`pos` / `installment`), `label` (e.g. "Kassa terminalı", "BirKart"),
  `bank_name`, `term_months` (installment only, 1–36), `pos_channel_id` (installment only, required, same store, kind
  `pos`), `refund_returns_commission` (pos only, default false), `markup_pct` (installment only, 0–50, default 0),
  `active`, `created_at`. Unique `(store_id, pos_channel_id, label, term_months)`.
- `payment_channel_rates` (append-only, no UPDATE or DELETE grant): `id`, `store_id`, `channel_id`, `pct`
  (pos 0–10, installment 0–30), `fixed_fee` (0–100, default 0), `created_by`, `created_at`. The current rate is the
  newest row; no row = "not set" (BR-19), which is not 0.
- Payment rows: `channel_id`, `commission_pct`, `commission_fixed`, `commission_est` on `counter_sale_payments`,
  `pickup_payments`, `reservation_payments`, `courier_handover_orders`, `counter_debt_entries`; NULL for cash, debt
  and kartdan karta (BR-13). `customer_return_refunds` gets `channel_id` and `commission_reversed`.
- `counter_sale_payments.markup_amount` (default 0). New method `installment` in every store's `payment_methods`
  and in `DEFAULT_PAYMENT_METHODS`.
- `categories.installment_max_months`, `products.installment_max_months` (NULL = next level, 0 = never).
- `bank_payouts.channel_id` (the POS terminal). A payout covers chosen days of that terminal's money **streams**:
  its card money and the money of each installment card on it (the approved money screen shows "BirKart taksit"
  apart from the terminal's card money). Each (stream, day) is ticked on its own, so one payout can take card and
  installment days together or apart (decision 4). The day key in `day_amounts` gains the stream; the exact format is
  set in PR 6 together with `bank_payout_days`.
- RLS on both new tables with tenant-scoped policies (`supabase/AGENTS.md`); writes only through owner functions.

## 4. Rules: ordinary flow, and the earlier decision each one meets

- **Rate on a payment (BR-5, BR-12).** Ordinary: the write function reads the channel's newest rate and stores pct,
  fee and `commission_est = round(amount × pct / 100 + fee, 2)`. Meets S8 (2026-12-14): the estimate stops using
  `bank_settings`; the payout's actual commission still replaces it for the days it covers.
- **Card leg picks a terminal (BR-9).** Ordinary: one active terminal with a rate → used without asking; more →
  required (`ST206`). Meets S6 till payments: the PK `(sale_id, method)` still allows one card leg per sale, so two
  terminals in one sale are not possible in v1 (the seller makes two sales).
- **Terminal or plan with no rate (BR-19).** Ordinary: hidden from sellers and listed in the owner's Today queue.
  Meets provisioning: a new store gets one terminal "Kart terminalı" with no rate (*proposal*). So that card sales
  never stop, a store's **only** active terminal stays usable with `commission_est` NULL (shown as "faiz yazılmayıb"
  on the money page) until a rate is saved. Decision 1 (§11).
- **Installment leg (BR-10, BR-1a).** Ordinary: terminal first, then active plans with a rate linked to it, then a
  term no longer than the cart allows (§2 rule; `ST207` if the leg is larger). Meets the S6 seller limits: a sale held
  for approval keeps its installment leg as entered and the rate is read at posting.
- **Limit resolution (BR-6, BR-6a, BR-7).** Ordinary: product value, else the shortest value set on the product's
  categories (`product_categories`), else the store default. Meets the catalog import: one optional column.
- **Markup (BR-11).** Ordinary: `markup_amount = round(leg × markup_pct / 100, 2)`, added to `total_amount`, revenue
  with no cost. Meets the margin report: markup stays out of line margins (BR-20 is after v1).
- **Refunds (BR-17).** Ordinary: a card or installment refund stores `commission_reversed = round(refund × original pct
  / 100, 2)` only when the terminal (for a plan: its linked terminal) has `refund_returns_commission`; the fixed fee
  is never reversed. Meets S11 (till refunds go back by the sale's legs): installment is a leg like card, refunded
  after debt and before card. Meets #349 (exchange with no money out): installment matches only the same plan.
  Markup on a refund: decision 2 (§11). A same-day void already drops the payments (`status <> 'posted'`).
- **Payouts per channel (BR-16).** Ordinary: the owner picks a terminal, types the amount, the client preselects
  the oldest unpaid (stream, day) pairs whose expected net is closest (U7), `record_bank_payout` gets `p_channel_id`.
  Meets S8 "payouts per day": days become per channel; a late courier hand-over is in transit again on its channel.
- **Net profit (BR-15).** Ordinary: actual from payouts on covered days, else the sum of `commission_est` less
  `commission_reversed`. Meets S8: card days before the bank start stay in the starting balance.

## 5. Write paths that change

`post_counter_sale` (and the held-sale approval), pickup payment, deposit payment, courier hand-over acceptance,
debt repayment, till and order refunds. Each takes `channel_id` for card (and installment at the till), reads the rate
through one helper `payment_channel_rate(channel_id)` (*new*, NULL when not set) and rejects an inactive channel or one
from another store (`ST208`). `bank_money_items` gains `channel_id` and stream columns and the
`installment` method; `money_summary` and `bank_expected` read the stored estimates.

## 6. API and permissions (OpenAPI first, then codegen)

- `GET /admin/payment-channels`: owner full rows with current rate and `rate_set`; anyone with `counter.view`,
  `orders.view` or `money.view` gets `id, kind, label, bank_name, term_months, pos_channel_id, active` only (BR-13).
- `POST /admin/payment-channels` (one terminal, or one installment card with several terms: U1), `PATCH
  /admin/payment-channels/:id`, `POST /admin/payment-channels/:id/rates`: owner only, like `set_bank_commission`.
- `PUT /admin/bank/settings` keeps working for one release by writing a rate row on the migrated terminal.
- Till, pickup, deposit, courier and debt payloads: optional `channel_id` per card or installment leg.
- `POST /admin/bank/payouts`: `channel_id` and the (stream, day) pairs. `GET /admin/bank`: days per channel and stream, and
  `channels_missing_rate` for the Today queue. New functions registered in `artifacts/api-server/src/lib/rpc-permissions.ts`.

## 7. UI (designs: desktop and mobile on the canvas)

Settings → Bank (`BankSettingsSection.tsx`): terminals, installment cards grouped under their terminal, multi-term
form (U1), rate history, store default. Till (`SplitPaymentEditor.tsx`, `payments.ts`, `PaymentConfirmationModal.tsx`):
terminal by bank name, last used on this device preselected (U3, browser storage per store); "Taksit" method;
customer sentence for lines that cannot go on installment (U4); "Terminala yazın" amount (U5); reminder by Tamamla
(U6). Receipt (`ReceiptModal.tsx`, `CounterReceiptPage.tsx`): plan and markup line. Product and category forms
(`ProductFormPage.tsx`, `CategoryForm.tsx`, `ProductImportPage.tsx`): limit field and the effective-limit line (U2);
product list filter (U2). Money (`MoneyPage.tsx`): per-channel in transit, payout form with suggested days (U7).
Today (`queue-items.ts`): "Komissiya faizi yazılmayıb: {label}". Phone width as the mobile designs (issue AC
"Mobile"). Copy in az, en and ru; run a `modern-web-guidance` search before UI code.

## 8. Migration and rollback

One migration per PR, test database only. Backfill: each store gets one terminal; if it has `bank_settings`, one rate
row with its `commission_pct` and `updated_by`, else a rate of 0 (today's code reads a missing row as 0, so behaviour
does not change). Old card payment rows get that terminal and a snapshot at the current rate, so every estimate on the
money page is the same before and after (tested). Old payouts get that terminal. Every store gets the `installment`
method row. Rollback: the new columns are nullable and the old functions are kept until PR 6, so reverting a PR
restores the old reads.

## 9. Tests (database tests for every money change; `money-reviewer` on each PR)

Snapshot unchanged after a rate change; 60 cash + 40 card at 2 % = 0.80; fixed fee once per leg; a 12-month term
refused when the eligible lines cover less than the leg; limit order product → shortest category → store default;
plan on another terminal refused; plan without a terminal cannot be activated; markup in total and revenue, not in
cost; refund with the terminal setting on and off; same-day void; payout per channel and per installment card;
migration gives the same estimates; RLS cross-store on both tables; a seller cannot read pct or fee; the only
no-rate terminal still takes a card sale. Unit: picker visibility, term options, U4 sentence, U5 amount, U7
suggestion (exact, closest, none). E2E: till sale with installment + cash and its receipt.

## 10. Branch and PR order

**One feature branch** (Ilkin, 2026-12-21): every #407 PR, this note included, targets `feat/bank-commission-407`
(cut from `main` 6262227). Only the finished branch merges into `main`, in one PR that closes #407. While it lives,
`main` is merged into it after each merge to `main` (never a rebase), so the final PR has no surprise conflicts.
CI (`test.yml`, `schema-replay.yml`) runs only on PRs into `main`, and `host-migrate.yml` only on a push to `main`,
so the migrations reach the test database only after the final merge. Checks, a middle way (Ilkin, 2026-12-21):
every PR into the branch runs `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants` locally and lists
the results in its description; the PRs that change the database or money code (2, 4, 5, 6) also get one manual
`test.yml` run (`workflow_dispatch` on their head), because `api-integration` needs Supabase and cannot pass locally;
the final branch → `main` PR runs the full CI.

Order of the PRs into that branch, each one complete on its own:

1. This note (docs). 2. Schema, backfill, RLS, `bank_money_items` and `money_summary` on stored estimates (fixes the
rate-change bug before any screen). 3. Owner settings API and screen, Today item. 4. Till: terminal, installment,
markup, receipt. 5. Pickup, deposit, courier, debt repaid; refunds. 6. Payouts per channel, money page, U7; drop the
old payout signature. 7. Product and category limits, import, list filter.

## 11. Decisions (Claude, under Ilkin's "answer them yourself", 2026-12-21; Ilkin may veto)

1. **A store's only terminal with no rate keeps taking card sales**, with `commission_est` NULL, shown as "faiz
   yazılmayıb" on the money page and in the Today queue. Blocking card sales would stop a shop's ordinary trade over
   a setting; the cost of the gap is only a missing estimate, and the payout still records the actual commission.
   A second terminal or a plan with no rate stays hidden from sellers (BR-19).
2. **The markup is refunded in proportion to the installment money refunded**, rounded to 1 qəpik, the last refund
   of the leg taking the remainder. A customer who returns goods should not keep paying for an installment they no
   longer have, and a refund the customer can check by hand avoids disputes.
3. **Installment is sold only at the till in v1.** It is the only place with an approved design; pickup, deposits,
   courier and debt repaid take card with a terminal. Adding installment there later is the same leg on more paths.
4. **Payouts work whether the bank pays installment money with card money or apart** (§3, streams). This answers
   usability finding 9 without waiting for the pilot bank; asking the bank still tells the owner what to expect.

## 12. Blocked

None: every existing name above was found on `main`.
