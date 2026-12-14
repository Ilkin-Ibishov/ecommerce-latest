# Business plan: "Create your own store" — the platform homepage and tenant sign-up

Superseded on 2026-12-09 for what is built: the landing and self-serve sign-up shipped (#88, #165), with prices and limits in `docs/archive/design-notes/self-serve-signup-pricing.md`. Per-plan "points" (physical locations) are dropped from v1. Read the rest as background only.

Written 2026-11-28 by the orchestrator, as stakeholder and business analyst, at the owner's request.
A plan, not a spec: it decides *what* and *in what order*. Each phase gets its own spec in
`docs/tasks/` before any code. Prices and market figures are hypotheses until §10's decisions are taken.

## 1. Summary

The owner wants a platform homepage where any shop owner presses **"Create your own store"** and gets
a working store. The product is ready for this in function (storefront, counter till, warehouse
ledger, delivery, WhatsApp notifications, a control plane with plans, invoices and a 14-day trial).
It is not ready in three ways that decide the order of work:

1. **No production exists**, and the database cannot be rebuilt from the repository alone
   (`docs/knowledgebase/supabase-projects.md`). Nothing can be sold until store #1 runs in production.
2. **The code serves one store per stack.** On 2026-11-30 the owner chose the shared model before
   first production (`docs/archive/tasks/shared-multi-tenancy.md`): one database and one deployment for
   every store. Its spec is approved; it is not built.
3. **No price and no signed customer** (`docs/STATUS.md`, "Open — business"). A sign-up page sells a
   price; there is none yet.

**Order (owner, 2026-11-30): rebuildable database → shared multi-tenancy → first production store →
homepage.** An approval step can stay at first, as a guard against spam and fraud rather than cost.
The owner accepted that this delays the first store.

## 2. Who it is for

| | Primary customer (first 12 months) |
|---|---|
| Who | Small Azerbaijani shops: one or two physical points plus Instagram/WhatsApp selling |
| Size | Hundreds of SKUs, tens of sales a day (the scale this product is built for — `AGENTS.md`) |
| Pain | Stock kept in a notebook or Excel; online and counter sales not in one place; orders lost in DMs |
| Today's alternatives | Instagram + WhatsApp only; Excel; a foreign site builder with no AZ till, no stock ledger and no WhatsApp sign-in |
| Buyer | The shop owner, on a phone, in Azerbaijani or Russian |

**Why us** (differentiators that already exist in code): AZ/RU/EN; WhatsApp OTP sign-in and order
notifications; counter till and online store on one stock ledger; delivery fee at confirmation; cash
on delivery; local support in the customer's language.

**Gaps a buyer will ask about:** online card payment (none integrated; cash on delivery only), a
mobile app (`docs/tasks/mobile-app.md`, not built), templates/themes (one design today).

## 3. What the shop owner experiences

1. **Homepage** (platform domain, not a store): what it does, three screenshots, prices, FAQ,
   "Create your own store" button. AZ and RU first.
2. **Sign-up, step 1:** store name, desired address (`<slug>.<platform-domain>`), phone.
   Phone confirmed by the WhatsApp OTP that already exists.
3. **Step 2:** what you sell (free text, for our segmentation only — never a column named after an
   industry), approximate product count, number of physical points, language, plan.
4. **Waiting screen** — phase 1: "We will open your store within one working day" plus a WhatsApp
   message on approval. Phase 3: a live progress bar.
5. **First login** to the new store's admin, with an onboarding checklist: logo and name, first ten
   products, delivery fee, connect your WhatsApp number (`docs/tasks/store-whatsapp-sender.md`),
   your own domain (optional).
6. **Go live** once the checklist is done; the trial clock (control plane `billing_config.trial_days`,
   default 14) starts at go-live, not at sign-up, so setup time is not trial time.

## 4. What the platform owner experiences

- A **"New store requests"** queue in the platform console: request details, phone verified, a
  duplicate check (same phone or similar name), **Approve** / **Reject**.
- **Approve** runs the resumable store creation of `docs/archive/tasks/shared-multi-tenancy.md` §6 and shows
  each step's status.
- Existing control-plane tools then apply: plans, invoices, grace periods, suspension, offboarding,
  impersonation for support.

## 5. Economics

Costs from `docs/archive/tasks/store-provisioning.md` §10 (list prices, 2026-11-25; 1 USD ≈ 1.70 AZN):

| | Per month |
|---|---|
| Platform fixed: Supabase Pro + Vercel Pro + Railway Pro | ≈ $65 ≈ 110 AZN |
| Each additional store, isolated model: Supabase compute + Railway usage | ≈ $12–15 ≈ 20–25 AZN |
| Each additional store, shared model (chosen 2026-11-30) | no separate stack; usage grows with load, not measured |
| Owner's time per new store today (manual setup) | about one day (`store-provisioning.md` §1) |

**Price hypothesis — to be tested with the design partner, not published yet:**

| Plan | AZN / month | For | Limits (control plane `quota_limits`) |
|---|---|---|---|
| Start | 49 | online store only | 1 point, 300 products, 2 staff |
| Biznes | 99 | store + counter till + warehouse | 2 points, 2 000 products, 5 staff |
| Pro | 179 | several points, priority support | higher limits, own domain set up for you |

Yearly payment: two months free. Break-even on infrastructure alone, shared model at list prices
and before usage: **3 stores on Start** (110 ÷ 49) or **2 on Biznes** (110 ÷ 99). The isolated model
needs 4–5 and 2. Development and support time are in neither figure. The real cost is support and onboarding time — measure it from
store #1 (§8) before lowering any price.

## 6. Tenancy model — the decision that drives everything else

| | Isolated (current code) | Shared (chosen 2026-11-30, not built) |
|---|---|---|
| Cost per store | ≈ 20–25 AZN/month | no separate stack; usage only |
| Time to create a store | 10–15 min (estimate; the CLI is not built) | no infrastructure to create; not measured |
| A free trial | needs a stack every time | usage only |
| Schema change | applied to N databases | applied once |
| Isolation | strong, by construction | by RLS, composite keys and tests; one mistake can affect several shops |
| Effort | the CLI (one phase) | "Very High" — every table, route and auth path |

**Decision (owner, 2026-11-30): shared, before first production.** This replaces the 8–10 store
threshold. With no production store, there is no live store to migrate. The cost is a later launch
and a security boundary that must pass the spec's isolation tests and independent review first.

## 7. Phases and the gate each must pass

| Phase | What ships | Gate to start the next |
|---|---|---|
| **0. First production** | Reproducible database (S3a, S3b); shared multi-tenancy T0–T5 and its security review; production control plane; store #1 (the design partner) live; a signed agreement and a price | Store #1 has sold for 30 days; support hours per week measured |
| **1. Homepage + approved sign-up** | Platform homepage and pricing; the sign-up flow of §3; request queue and Approve button of §4; terms of service and privacy policy | Two stores created from requests with no manual fix; 3–5 paying |
| **2. Billing that runs itself** | Invoices sent automatically by WhatsApp; bank transfer or local card acquiring for the subscription; automatic suspension after grace | Trial → paid conversion measured over 10+ sign-ups |
| **3. Instant self-serve** | Approval removed for verified phones if abuse is low; live progress screen | — |

Phase 0 is the critical path: first a database that can be rebuilt, then the shared model on top.

## 8. How we will know it works

| Metric | Target to start with |
|---|---|
| Homepage visitor → sign-up request | measure first, then set |
| Request → store live (checklist done) | ≥ 60 % within 7 days |
| Go-live → first order | ≤ 7 days |
| Trial → paid | ≥ 40 % |
| Monthly churn of paying stores | ≤ 5 % |
| Infrastructure cost per store | measure on the shared stack, then set |
| Support time per store per month | measure on store #1; it sets the real price floor |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Building the platform before anyone pays | Phase 0 gate: a signed design partner and a price before phase 1 starts |
| Spam or fraudulent shops under our domain | OTP-verified phone, one request per phone, manual approval, terms with a takedown clause; suspension exists in the control plane |
| One flaw or leaked key reaches several shops | Database-enforced store boundary, narrow service-role use, two-store tests on every route and an independent review (`shared-multi-tenancy.md` §4, §8) |
| A shop owner reads another shop admin's sign-in code | One account per store and phone (`shared-multi-tenancy.md` §4.1) |
| A restore rewinds every shop, or an outage stops them all | Single-store restore and export tested before the first paying store; per-store quotas |
| Provider terms or prices change | Recheck at launch (`store-provisioning.md` §12); keep the price above cost × 2 |
| Personal data of shop customers | Privacy policy and data-processing terms before phase 1; legal review of Azerbaijani personal-data law — not done |
| No online payment | Cash on delivery and bank transfer at first; local card acquiring is phase 2, chosen from what Azerbaijani banks offer |

## 10. Decisions the owner has to take

1. **Platform brand and domain** — the homepage and every `<slug>.<domain>` address depend on it.
2. **Price and plans** — confirm, change or replace §5's hypothesis, ideally with the design partner.
3. **Who approves requests and who onboards new shops** — and in what time (the promise on the
   waiting screen).
4. **The legal entity** that signs contracts and issues invoices.
5. **Trial:** 14 days from go-live (recommended), or another length, or none (paid first month).
6. **Launch delay: accepted 2026-11-30.** The first real store waits for the shared model and its
   security review. Still open: whether to build a lead-collection homepage in parallel.

## 11. Not verified / assumptions

- No market sizing: the number of Azerbaijani shops in the segment and their willingness to pay are
  not researched. Prices in §5 are hypotheses.
- Competitor prices were not checked for this plan.
- The exchange rate is taken as 1.70 AZN per USD.
- The auth-hardening spec (slices S1, S3) that `store-provisioning.md` depends on is not in this
  repository; nor is `.kiro/specs/shared-multi-tenancy/requirements.md`, which the roadmap cites.
  `reproducible-database.md` (S3) and `shared-multi-tenancy.md` now replace S3 and that file. S1 is
  still missing; two messaging specs depend on it.
- Infrastructure prices are the provisioning spec's 2026-11-25 list prices, not quotes.
