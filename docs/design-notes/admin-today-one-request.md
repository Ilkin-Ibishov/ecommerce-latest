# Admin Today screen: one request instead of ten

Status: proposed, waiting for the owner's review (2026-12-30). Owner's request in chat: make the admin faster.

## Problem (measured on golden-gifts, 2026-12-30)
- Opening `/admin` sends 15 API calls; the data is complete after 2.1 s warm and 2.9 s cold.
- One admin request takes ~0.15 s on its own. When the 12 that open at once run together, each takes 0.5–1.3 s
  (Railway logs). Supabase slows down when it gets that many calls at the same time.
- Every request first runs the sign-in check (Supabase Auth `getUser`) and a role read (`get_team_access`, or a
  `users` select for owner-only routes). Ten Today requests therefore cost 20 calls before any data is read.
- Checking tokens locally (#885) was dropped. A password reset must end old sessions at once, and a local check
  would let them run for up to an hour.

## Proposal
One `GET /admin/today` returns what the Today page needs, as sections. It runs the sign-in check and role read
**once**, then reads every section in parallel on the server.

| Section | Replaces | Permission (read with `can(req, …)`) |
|---|---|---|
| `summary` | `dashboard/summary?view=today` | money.view (route guard) |
| `signals` | `inventory/signals/summary` | stock.view |
| `agedHolds` | `orders/aged-holds?count_only` | orders.view |
| `sales` (today, yesterday) | `money/summary` ×2 | money.view |
| `moneyPlaces` (cash box, bank, courier held, counter debts) | 4 calls | money.view; counter.view for cash box, courier held and debts |
| `onboarding` | `admin/onboarding` | owner only |

- The route guard is `money.view`, the same gate as the page (`admin-layout/modules.ts`). Sections a user may not
  read come back as `null`, so nobody sees more than today.
- Each section fails on its own (`Promise.allSettled`). A failed section returns `null` with `error: true`, is
  logged, and its tile shows "—" as it does now. One slow or broken section never blocks the rest.
- No new query logic: each section calls the function its old route uses, moved out of the route file into
  `src/lib/` when it is not already there. The old routes stay, because the Reports and Money pages still use them.
- The layout calls (`me`, `site-settings`, `inbox/count`, `plan`) are not touched. They serve every admin page and
  are a separate step if Today is still slow after this.
- The contract goes into `openapi.yaml` first. Each section reuses the old route's response schema; inline schemas
  are lifted into named components. Zod and types are generated.

Result: Today opens with 6 calls instead of 15, and the Auth and role reads drop from 13 to 4.
Estimate: data complete in ~1.2 s instead of 2.1–2.9 s. This is a guess until it is measured after the deploy.

## Rollout: two PRs, no fallback code
1. **API PR:** the new route, its tests and the contract. After the merge, the owner says yes and it is deployed to
   Railway test. Nothing calls it yet, so the order is safe.
2. **Store PR:** the Today page reads `/admin/today` through one TanStack query
   (`["admin","today",storeId,userId,nonce]`, staleTime 0 as now). An admin write already invalidates every
   `["admin"]` key. Merge it only after step 1 is live. Cloudflare deploys the store on merge, so this order needs
   no "old API" fallback.

## Edge cases
- Seller with money.view but not counter.view: `moneyPlaces` has only `bank`, as now.
- Owner: everything plus `onboarding`. Staff: `onboarding` is `null`.
- Paused or suspended store: the route is a GET, so the existing `admin_read` gate lets it through.
- Signals 403 today triggers a second `/signals/low-stock` call on the client. With permission checked on the
  server, a `null` section replaces that retry.

## Tests
- Unit (route): each permission combination returns exactly its sections; one failing section returns `null` plus
  `error` while the others are filled; a user with no money.view gets 403.
- Integration: an owner and a seller in one `createTestStore` store get the same numbers from `/admin/today` as from
  the old routes.
- Store: the Today page shows the same tiles from the one response, and "—" for a `null` section.

## Trade-off and alternative
- A combined route repeats nothing but ties one screen to one endpoint. If Today changes, the route changes with it.
- The alternative was to keep ten calls and make each cheaper (cache the role read per request burst). That is an
  API-side cache, which AGENTS.md rules out.
