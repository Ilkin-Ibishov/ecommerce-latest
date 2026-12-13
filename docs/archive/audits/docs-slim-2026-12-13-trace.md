# Docs slim-down 2026-12-13: rule trace

Record for the PR that split the business rules and slimmed agent context. It shows where every old rule and line
went and what was dropped on purpose. Nothing here is live guidance.

## How it was checked

A script took every non-blank line of the old file from `origin/main` (commit `ff513a44`), collapsed whitespace and
looked for it in the new files. Lines not found are listed below with the reason. Rules were moved **verbatim**: no
rule text was reworded, so no meaning could change. Counts per status (D / B / P / O) were compared per section.

## docs/business-rules.md → docs/rules/

338 non-blank lines checked. 325 found unchanged. 13 not found, all headings or intro wording, none a rule:

- 11 `## N. Title` headings became the `# §N. Title` heading of each section file.
- "One file for every business rule…" and "**A new rule is added here in the same PR that builds it.**…" became
  "Every business rule of the product, one file per section in `docs/rules/`…" and "**A new rule goes into its
  section file in the same PR that builds it.**" in the index. Same rule, new place.

| Section | New file | Old D / B / P / O | New D / B / P / O | Result |
|---|---|---|---|---|
| §1 Stores and accounts | `docs/rules/01-stores-and-accounts.md` | 11 / 1 / 0 / 0 | 11 / 1 / 0 / 0 | same |
| §2 Catalog and prices | `docs/rules/02-catalog-and-prices.md` | 13 / 1 / 0 / 0 | 13 / 1 / 0 / 0 | same |
| §3 Stock | `docs/rules/03-stock.md` | 15 / 2 / 0 / 0 | 15 / 2 / 0 / 0 | same |
| §4 Orders | `docs/rules/04-orders.md` | 14 / 0 / 0 / 0 | 14 / 0 / 0 / 0 | same |
| §5 Counter | `docs/rules/05-counter.md` | 17 / 1 / 0 / 1 | 17 / 1 / 0 / 1 | same |
| §6 Money | `docs/rules/06-money.md` | 15 / 0 / 0 / 0 | 15 / 0 / 0 / 0 | same |
| §7 Plans and trial | `docs/rules/07-plans-and-trial.md` | 8 / 0 / 0 / 0 | 8 / 0 / 0 / 0 | same |
| §8 Language and copy | `docs/rules/08-language-and-copy.md` | 3 / 0 / 0 / 0 | 3 / 0 / 0 / 0 | same |
| §9 Design | `docs/rules/09-design.md` | 3 / 0 / 0 / 0 | 3 / 0 / 0 / 0 | same |
| §10 Customers and their data | `docs/rules/10-customers-and-their-data.md` | 3 / 0 / 0 / 0 | 3 / 0 / 0 / 0 | same |
| §11 Bundles | `docs/rules/11-bundles.md` | 11 / 0 / 0 / 0 | 11 / 0 / 0 / 0 | same |

The status legend and the `[delegated …]` note stay whole in the index and in short form at the top of each file.
Old references like "business-rules.md §5" still resolve: the index maps each § to its file.

## docs/agent-workflow.md

126 non-blank lines checked. 119 found unchanged. 7 not found:

| Old line | Now |
|---|---|
| `1. AGENTS.md: the house rules…` (2 lines) | Dropped as a duplicate. `AGENTS.md` itself says it is the house rules and names the scoped files. |
| Items `2.`–`5.` of "Where things are" (4 lines) | Same text, renumbered 1–3; item 5 (folders deleted on 2026-12-06 and how to recover them) moved to `docs/knowledgebase/agent-ops-gotchas.md` § Removed folders. |
| `## Operational notes` heading | 24 of its 25 bullets moved verbatim to `docs/knowledgebase/agent-ops-gotchas.md`. The 25th, "Claude sub-agents as builders", records an owner decision and stays in § Sub-agent model tiering. |

Added: the `slice-cycle` pointer (from branch `claude/slice-cycle-pointer`) under § The pipeline and in `AGENTS.md`.

## Other changes

- Skill and agent descriptions: rewritten in third person, about 200 characters each, every trigger word kept.
  3,894 → 3,348 characters loaded in every session.
- `.ignore`: the generated API client and Zod files are hidden from search from the repository root.
- Archived: `docs/planning/self-serve-store-creation.md` (superseded 2026-12-09) → `docs/archive/planning/`.
- Contents lists added to `docs/design-notes/bundles.md`, `docs/design-notes/data-map-and-flows.md` and
  `docs/knowledgebase/supabase-projects.md`.

## Considered and not done

- `docs/decisions.md` was not reworded. Each row records who decided what and when; rewording risks changing a
  decision, and the file is read only when needed.
- `paths:` on skills was not added. It would hide `openapi-codegen` and `locale-key-add` until a matching file is
  open, which is after the moment `AGENTS.md` tells agents to use them. The saving would be about 0.5 KB.
- The deferred specs (`mobile-app`, `product-comparison`, `seo-optimization`, `store-whatsapp-sender`,
  `telegram-staff-otp`) and the active `shared-multi-tenancy` stay in `docs/tasks/`. They are owner-requested future
  or open work, live design notes cite them, and `docs/archive/` is for finished work.
- No contents list in `docs/tasks/warehouse-roadmap.md`: specs under `docs/tasks/` are not edited by agents.

## Round 2 (2026-12-13, after #300 and #304)

| Change | Rules affected | Check |
|---|---|---|
| Six design notes of built phases moved to `docs/archive/design-notes/` (store-deletion-retention, seller-trial-tracking, self-serve-signup-pricing, per-store-auth-whatsapp, product-import, session-and-order-atomicity) | none: moved whole | links updated; code comments name them by file name |
| Legend in all 11 `docs/rules/` files shortened ("Status:" and bold dropped; "settled by Claude" → "Claude decided") | none | same four letters, same veto clause |
| §1 tightened (own domain, roles, owner-only list, automation) | 12 bullets, statuses D,D,B,D×9 unchanged | every source tag kept; facts checked bullet by bullet |
| `testing-tiers` description said env-validation needs Supabase | fixed: it runs offline in `test:unit` | `package.json` `test:unit` |
| `session-start` said 33 audit rules | count dropped (35 today; it drifts) | `scripts/audit/rules/` |
| `decisions.md`: 2026-11-28 "M3b offline till dropped" and the first debt row's "store-wide cap is open" | marked superseded by the later 2026-12-13 rows | text otherwise unchanged |
| `STATUS.md`: stale `main` SHA and open PR list | refreshed from `pnpm run status:facts` | — |

Considered and not done: rewording the other rule sections, skills, agents and scoped AGENTS.md. They are already
terse; a trial on §1 saved under 4% and every rewrite risks a change of meaning. `decisions.md` keeps its rows
as a dated log: replacing them with pointers would lose what was decided when.
