# Business rules (the bible): index

Every business rule of the product, one file per section in `docs/rules/`. Code and designs follow these files, not
the other way round. **A new rule goes into its section file in the same PR that builds it.** A rule that exists only
in chat or in a design is not a rule. A reference like "business-rules.md §5" means `docs/rules/05-*.md`.

Read only the sections your task needs. Owner decisions with dates: `docs/decisions.md`. Stock invariants in depth:
skill `inventory-domain`.

Status of each rule: **D** decided by the owner · **B** built and verified in code · **P** proposed, needs the owner's
yes · **O** open question. Source in brackets. `[delegated 2026-12-10]` and `[delegated 2026-12-13]`: the owner asked Claude to settle these business-logic
choices without asking; they count as D and the owner may veto any of them. Reasons: `docs/archive/audits/business-rules-audit-2026-12-13.md`.

| § | File | Covers |
|---|---|---|
| §1 | [`01-stores-and-accounts.md`](rules/01-stores-and-accounts.md) | stores, accounts, roles, who may do what, no automation |
| §2 | [`02-catalog-and-prices.md`](rules/02-catalog-and-prices.md) | products, variants, prices, cost, discounts on price |
| §3 | [`03-stock.md`](rules/03-stock.md) | stock, receipts, counts, write-offs, reservations |
| §4 | [`04-orders.md`](rules/04-orders.md) | online orders, delivery, couriers, order edits |
| §5 | [`05-counter.md`](rules/05-counter.md) | counter sales, payment methods, discounts, coupons, debt (Borc), returns |
| §6 | [`06-money.md`](rules/06-money.md) | cash close, bank balance, expenses, deposits, reports |
| §7 | [`07-plans-and-trial.md`](rules/07-plans-and-trial.md) | plans, prices, limits, free trial |
| §8 | [`08-language-and-copy.md`](rules/08-language-and-copy.md) | languages and wording |
| §9 | [`09-design.md`](rules/09-design.md) | design system |
| §10 | [`10-customers-and-their-data.md`](rules/10-customers-and-their-data.md) | customer accounts and data removal |
| §11 | [`11-bundles.md`](rules/11-bundles.md) | bundles (gift boxes): model, preparing, selling, refunds |
| §12 | [`12-staff-results-and-bonus.md`](rules/12-staff-results-and-bonus.md) | staff results, attribution and bonus |
