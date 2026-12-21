# Superseded decisions

Rows moved out of `docs/decisions.md` because a later row states the whole current rule. Kept for the date and the
reason. Newest first. Do not follow these.

| Date | Decision | Where it applies |
|---|---|---|
| 2026-12-14 | *Superseded 2026-12-14 by the Cloudflare row (frontend left Vercel).* Vercel deploys only from `main` (Ilkin, 2026-12-14 09:07). `git.deploymentEnabled` turns off deploys for every other branch, so PR pushes create no deployment at all; the Ignored Build Step alone still created a canceled deployment per push and project, and those used up the Hobby plan's 100 a day. No PR previews. | `vercel.json`, `artifacts/api-server/vercel.json`, `scripts/vercel-ignore.sh` |
| 2026-12-13 | *Superseded 2026-12-14 by the shop-redesign row (design D in v1).* The storefront reskin (#283) and the admin shell redesign (#284) wait until after v1. Both issues say not to start before the owner approves the epic decisions, and the owner's rule is that shop and store screens keep their current look (Satio only on the main landing pages). S12 ships the new category and review screens in the current look. Decided by Claude on delegation; the owner may veto. | `docs/audits/s12-open-items.md` item 5, #283, #284 |
| 2026-12-08 | *Superseded 2026-12-13.* Validation source of truth is local zod schemas in the API (41 files use them, 8 use generated `@workspace/api-zod`). OpenAPI describes only the public storefront endpoints that the frontend hooks use; do not mirror the admin API into it. No mass migration; move a route to generated zod only when its OpenAPI entry changes. Decided by the CTO under Ilkin's delegation (#151). | `artifacts/api-server`, `lib/api-spec` |
| 2026-11-28 | *Superseded 2026-12-13 (offline till, 24 hours).* The second shop's internet is reliable. M3b (offline till queue) stays dropped for both shops. | — |
| 2026-11-18 | *Superseded 2026-12-14 (two Supabase projects: test and `satio-prod`).* No production project exists yet. The only database is the test project `jcvsnoiacrknzejouxah`. | `docs/knowledgebase/supabase-projects.md` |
