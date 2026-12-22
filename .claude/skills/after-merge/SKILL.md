---
name: after-merge
description: "What to check and deploy after a PR merges into main: the migration workflow, the API on Railway, the storefront build on Cloudflare, and open feature branches. Use right after a merge to main, when asked whether a deploy is needed, or when the test site misbehaves after a merge."
---

# After a merge to `main`

Merging is not the end: `main` is the test environment. Names, URLs and commands live in
`docs/knowledgebase/test-deployment.md`; this skill says what to look at and in which order. Nothing here touches
production: that moves only when the owner merges `main` into `production`.

## 1. What did the merge change?

```bash
git fetch origin main && git diff --name-only <merge-sha>^1 <merge-sha>
```

| Changed | Needs |
|---|---|
| `supabase/migrations/**` | step 2 |
| `artifacts/api-server/**`, `lib/**` the API imports | step 3 |
| `artifacts/store/**`, `lib/**`, `cloudflare/**`, `wrangler.jsonc` | step 4 |
| only docs | nothing |

`test.yml` does not run again on the push to `main` (the PR run tested the merged code). If two PRs merged close
together and touch the same area, start a manual run (`workflow_dispatch`) on `main`.

## 2. Migrations (automatic)

`host-migrate.yml` applies new migrations to the test database on push to `main`. Check its run:

```bash
gh api 'repos/Ilkin-Ibishov/ecommerce-latest/actions/workflows/host-migrate.yml/runs?branch=main&per_page=3' \
  --jq '.workflow_runs[] | "\(.head_sha[0:8]) \(.status) \(.conclusion)"'
```

Red means the test database and `main` disagree: report it at once, never edit the merged migration (write a new
one). `supabase/host-migrate-cutoff.txt` holds a migration back when the code that needs it is not deployed yet.

## 3. API (by hand until the Railway Hobby plan, PR #375)

Railway does not deploy on merge. If step 1 says the API changed, the report says **"API deploy needed"**. Deploy
only when the owner asked for it and the Railway CLI is signed in on this machine; the commands are in
`test-deployment.md` › Redeploying. Then check `/api/healthz` and one route the PR changed. `healthz` says
nothing about the version, so the changed route is the real check.

**Order matters:** migration (step 2) before the API, because new API code calls new database objects.

## 4. Storefront and admin (automatic)

Cloudflare Workers Builds deploys `satio-storefront-test` from `main`. Check the build in the Cloudflare dashboard
or with the Cloudflare MCP, then open `https://test.satio.website` and the screen the PR changed. The storefront
goes live at once while the API waits for step 3: a screen that calls a new route fails until the API is deployed.
Say so in the report when it applies.

## 5. Open feature branches

For each open `feat/*` branch, say whether it now needs `main` merged in (conflicts or a changed file it uses).
Merge `main` into it only when the owner asks, through a PR or in the branch owner's session.

## Report, in this shape

One line per step: done (with run id or URL), not needed, or needed and waiting (who does it).
