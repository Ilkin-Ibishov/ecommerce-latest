# Owner decisions

Decisions the owner made, one line each, newest first. Status says what is true now; this file
says what was decided and must not be re-asked. The reasoning lived in handoffs that were deleted
on 2026-12-06. Recover them with `git show e652571:docs/archive/status/<file>.md`.

| Date | Decision | Where it applies |
|---|---|---|
| 2026-12-13 | Card money is tracked as one bank balance per store, like the till: a starting balance and commission rate in Settings, card sales in transit per day until the owner types the payout received (difference = commission), periodic checks against the bank app with a reason for any difference, and every expense marked cash or bank. Assumes one payout per day until Ilkin confirms. Agreed by Ilkin on the money page. | `docs/business-rules.md` §6, `docs/design-notes/data-map-and-flows.md` |
| 2026-12-13 | A cost price is required when a product or variant is created, so there is no missing-cost state or warning. Price and cost may change later, but each sale keeps its own prices, unit cost and computed totals; reports, margin and refunds read only those. Set by Ilkin. | `docs/business-rules.md` §2, §6, `docs/design-notes/data-map-and-flows.md` |
| 2026-12-13 | Bundles become a product kind sold online and at the counter. One box's price is split over its parts by list price × qty (largest remainder, qəpik), frozen with the sale; change-of-mind refunds cover returnable parts only; coupons skip boxes; assembled boxes stay counted as parts. Decided by Claude on delegation; the owner may veto. | `docs/business-rules.md` §11, `docs/design-notes/bundles.md` |
| 2026-12-13 | Selling above the standard price at the counter is normal practice in small shops: the seller enters the actual price, the owner can turn this off or set a maximum per store, the actual price is always recorded and reports show the above-standard difference per seller. Cuts stay under the discount limit. Decided by Claude on Ilkin's description; he may veto. | `docs/business-rules.md` §2, `docs/design-notes/roles-and-permissions.md` |
| 2026-12-13 | The owner delegates the open business rules to Claude. Claude decided the 7 audit questions and the 11 proposed rules (one discount limit, 10% default; discount stacking; order edits before dispatch and partial refusal; deposits; customer data; owner recovery phone; suppliers as a name list). Recorded as `[delegated 2026-12-13]`; the owner may veto any. The fiscal receipt for stores other than the first shop stays open until the accountant answers. | `docs/business-rules.md`, `docs/design-notes/roles-and-permissions.md`, `docs/audits/business-rules-audit-2026-12-13.md` |
| 2026-12-10 | The owner delegates standard business-logic choices to Claude ("no need to ask me"). They are recorded in the bible marked `[delegated 2026-12-10]` and count as decided. | `docs/business-rules.md` (PR #291) |
| 2026-12-10 | Delivery works exactly as in dukanim.az: per-store delivery methods (price, free-over amount, days, cities reached, pickup), a fixed list of 73 cities, fee computed at checkout and copied onto the order. | `docs/design-notes/categories-and-delivery-methods.md` (PR #291), #259 |
| 2026-12-10 | Every product belongs to exactly one category (main or sub). Two levels only. | same note §2 |
| 2026-12-10 | When the trial ends without a plan, the store pauses and the admin asks the owner to choose a plan. Yearly billing stays (10 months' price). | `docs/business-rules.md` §7 |
| 2026-12-09 | No online card payment in the first release. Customers pay on delivery (cash, or card on the courier's terminal) or at the counter. Online card payment (#258) comes after v1. | `docs/business-rules.md`, checkout |
| 2026-12-09 | No multi-location (several branches or separate warehouses inside one store) in the first release. Plans are limited by stores, products and staff, not locations. | `docs/tasks/warehouse-roadmap.md` (multi-location row) |
| 2026-12-08 | Validation source of truth is local zod schemas in the API (41 files use them, 8 use generated `@workspace/api-zod`). OpenAPI describes only the public storefront endpoints that the frontend hooks use; do not mirror the admin API into it. No mass migration; move a route to generated zod only when its OpenAPI entry changes. Decided by the CTO under Ilkin's delegation (#151). | `artifacts/api-server`, `lib/api-spec` |
| 2026-11-30 | Shared multi-tenancy (one database, `store_id` on rows) before the first production store. Do not use the project-per-store model. Each store gets its own account and phone. Launch is later as a result. | `docs/tasks/shared-multi-tenancy.md` §4, §10.1–3 |
| 2026-11-30 | Order: rebuildable database → shared multi-tenancy → first production store → "Create your own store" homepage. Sign-up may keep a manual approval step at first. | `docs/planning/self-serve-store-creation.md` |
| 2026-11-29 | Squash migrations to a pulled baseline (reproducible database §4). | `supabase/migrations/` |
| 2026-11-28 | Gift wrapping, gift messages and engraving: build them for both shops. Each shop decides per service whether it costs money. Each is a `track_stock = false` variant. | Needs the `track_stock` fixes first |
| 2026-11-28 | The second shop's internet is reliable. M3b (offline till queue) stays dropped for both shops. | — |
| 2026-11-28 | No named fields (VÖEN, address) on the receipt. M3 spec §11 stands. | — |
| 2026-11-28 | Claude sub-agents may build fix rounds. Sonnet handles normal rounds and Haiku handles mechanical work. | `docs/agent-workflow.md` |
| 2026-11-18 | No gift certificates or store credit. Reopen only as a separate phase. | `docs/tasks/warehouse-roadmap.md` |
| 2026-11-18 | The OTP test bypass stays in the test environment. It turns off with `NODE_ENV=production` (#45). | `docs/knowledgebase/supabase-projects.md` |
| 2026-11-18 | The agent handles git: commits, branches, PRs, and merging PRs whose CI is green. The architect reviews design notes. Product decisions, specs and the database stay with the owner. | `AGENTS.md` |
| 2026-11-18 | No production project exists yet. The only database is the test project `jcvsnoiacrknzejouxah`. | `docs/knowledgebase/supabase-projects.md` |
| 2026-11-13 | A plain non-fiscal receipt is enough (the accountant confirmed). | M3 counter sale |
