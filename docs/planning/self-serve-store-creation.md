# Business plan: "Create your own store" — the platform homepage and tenant sign-up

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
2. **Every store is its own stack** — its own Supabase project, Railway API and Vercel storefront
   (`docs/tasks/store-provisioning.md` §1). That makes each sign-up cost money and ~10–15 minutes of
   provisioning, so an *instant, free, anonymous* sign-up button would pay for every spam account.
3. **No price and no signed customer** (`docs/STATUS.md`, "Open — business"). A sign-up page sells a
   price; there is none yet.

**Recommendation: build the button now, but put a human approval behind it until shared
multi-tenancy exists.** The shop owner sees a self-serve flow; the platform owner approves each new
store with one click, and provisioning runs automatically. Instant self-serve comes when the
economics allow it (§7, phase 3).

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
- **Approve** runs provisioning (`docs/tasks/store-provisioning.md`, the CLI's steps behind the
  `/platform/stores/provision` endpoint that spec defers) and shows each step's status.
- Existing control-plane tools then apply: plans, invoices, grace periods, suspension, offboarding,
  impersonation for support.

## 5. Economics

Costs from `docs/tasks/store-provisioning.md` §10 (list prices, 2026-11-25; 1 USD ≈ 1.70 AZN):

| | Per month |
|---|---|
| Platform fixed: Supabase Pro + Vercel Pro + Railway Pro | ≈ $65 ≈ 110 AZN |
| Each additional store, isolated model: Supabase compute + Railway usage | ≈ $12–15 ≈ 20–25 AZN |
| Each additional store, shared multi-tenancy (later) | close to 0 until load grows |
| Owner's time per new store today (manual setup) | about one day (`store-provisioning.md` §1) |

**Price hypothesis — to be tested with the design partner, not published yet:**

| Plan | AZN / month | For | Limits (control plane `quota_limits`) |
|---|---|---|---|
| Start | 49 | online store only | 1 point, 300 products, 2 staff |
| Biznes | 99 | store + counter till + warehouse | 2 points, 2 000 products, 5 staff |
| Pro | 179 | several points, priority support | higher limits, own domain set up for you |

Yearly payment: two months free. Break-even on infrastructure alone, isolated model:
**4–5 stores on Start** (110 ÷ (49 − 20…25)) or **2 on Biznes** (110 ÷ (99 − 20…25)); corrected
2026-11-30 from "3 on Start". The real cost is support and onboarding time — measure it from
store #1 (§8) before lowering any price.

## 6. Tenancy model — the decision that drives everything else

| | Isolated (today) | Shared (roadmap item 26) |
|---|---|---|
| Cost per store | ≈ 20–25 AZN/month | ≈ 0 |
| Time to create a store | 10–15 min, automated by the provisioning CLI | seconds (a row) |
| A free trial | costs money every time | costs nothing |
| Schema change | applied to N databases | applied once |
| Isolation | strong, by construction | by RLS; one policy mistake exposes every shop |
| Effort | the CLI (one phase) | "Very High" — every table, route and auth path |

**Recommendation:** stay isolated until **8–10 paying stores** (the roadmap's own threshold). The
approval step makes the isolated model safe for sign-ups. Start the shared-tenancy spec when the
eighth store is signed, not before.

## 7. Phases and the gate each must pass

| Phase | What ships | Gate to start the next |
|---|---|---|
| **0. First production** | Reproducible database (the "S3" work); provisioning CLI; production control plane; store #1 (the design partner) live; a signed agreement and a price | Store #1 has sold for 30 days; support hours per week measured |
| **1. Homepage + approved sign-up** | Platform homepage and pricing; the sign-up flow of §3; request queue and Approve button of §4; terms of service and privacy policy | Two stores created from requests with no manual fix (the provisioning spec's own gate); 3–5 paying |
| **2. Billing that runs itself** | Invoices sent automatically by WhatsApp; bank transfer or local card acquiring for the subscription; automatic suspension after grace | Trial → paid conversion measured over 10+ sign-ups |
| **3. Instant self-serve** | Shared multi-tenancy, or approval removed for verified phones; live progress screen | — |

Phase 0 is the critical path. The homepage is worth little while no store runs in production, and
the provisioning CLI cannot run until the database can be rebuilt from the repository.

## 8. How we will know it works

| Metric | Target to start with |
|---|---|
| Homepage visitor → sign-up request | measure first, then set |
| Request → store live (checklist done) | ≥ 60 % within 7 days |
| Go-live → first order | ≤ 7 days |
| Trial → paid | ≥ 40 % |
| Monthly churn of paying stores | ≤ 5 % |
| Infrastructure cost per store | ≤ 25 AZN |
| Support time per store per month | measure on store #1; it sets the real price floor |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Building the platform before anyone pays | Phase 0 gate: a signed design partner and a price before phase 1 starts |
| Spam or fraudulent shops under our domain | OTP-verified phone, one request per phone, manual approval, terms with a takedown clause; suspension exists in the control plane |
| A shared credential reaches every shop | `APP_ROLE=store` and fresh per-store secrets (`store-provisioning.md` §3–4); the OTP bypass of #45 shows why checks belong in the smoke test |
| Migrations drift across N isolated databases | One replay command for all stores, run by CI; a reason to move to shared tenancy at 8–10 stores |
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
6. **Confirm the order:** phase 0 before the homepage (recommended), or build the homepage now in
   parallel as a lead-collection page only (no provisioning behind it).

## 11. Not verified / assumptions

- No market sizing: the number of Azerbaijani shops in the segment and their willingness to pay are
  not researched. Prices in §5 are hypotheses.
- Competitor prices were not checked for this plan.
- The exchange rate is taken as 1.70 AZN per USD.
- The auth-hardening spec (slices S1, S3) that `store-provisioning.md` depends on is not in this
  repository; nor is `.kiro/specs/shared-multi-tenancy/requirements.md`, which the roadmap cites.
  Both have to be found or rewritten before phase 0 and phase 3.
- Infrastructure prices are the provisioning spec's 2026-11-25 list prices, not quotes.
