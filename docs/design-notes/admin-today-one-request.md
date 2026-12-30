# Admin Today screen: one request instead of ten

Status: proposed, reviewed by product owner, BA and QA (PR #889); waiting for the owner's yes (2026-12-30).
Owner's request in chat: make the admin faster. Scope: the Today screen (`/admin`) only. Other admin pages do not
change here; we measure them after this.

## Problem (measured on golden-gifts, 2026-12-30, one load each)
- Opening `/admin` sends 15 API calls; the data is complete after 2.1 s warm and 2.9 s cold.
- One admin request takes ~0.15 s alone; 12 at once take 0.5–1.3 s each (Railway logs): Supabase queues them.
- Each admin request first checks the sign-in (Supabase Auth `getUser`) and reads the role (`get_team_access`, or a
  `users` select for owner-only routes): 2 calls before any data. Today's 10 own requests cost 20 of them.
- Checking tokens locally (#885) was dropped: a password reset must end old sessions at once.

## Proposal
One `GET /admin/today` returns what the Today page needs, as sections. It checks the sign-in and reads the role
**once**, then reads every section in parallel on the server. It needs its own `ROUTE_PERMISSIONS` entry
(`admin-route-guards.test.ts` fails without it).

| Section | Replaces | Permission (`can(req, …)`) |
|---|---|---|
| `summary` (pending count, recent orders) | `dashboard/summary?view=today` | money.view (route guard) |
| `signals` | `inventory/signals/summary` (with its low-stock list) | stock.view; the reorder count keeps its own stock.adjust check |
| `agedHolds` | `orders/aged-holds?count_only` | orders.view |
| `sales` (today, yesterday) | `money/summary` ×2 | money.view |
| `moneyPlaces` | `cash/box`, `bank`, `couriers/cash?held=1`, `counter/debts` | bank: money.view; the other three: counter.view |
| `onboarding` | `admin/onboarding` | owner only (old route: `requireAdmin`) |

**Dates are worked out on the server in Asia/Baku**, the way the client does it today: `sales.today` is Baku today,
`sales.yesterday` the Baku day before (`bakuToday()`, `lastDays(2)`), and `summary` covers the current Baku month
(`getDateRange("thisMonth")`). The route takes no dates.

**Each section reuses the function behind its old route**, moved out of the route file into `src/lib/` where needed.
Courier cash uses the `courier_held_summary` RPC (the `?held=1` path), never the per-courier fallback. The numbers
therefore match the Money and Reports pages by construction. The old routes stay, because Reports
(`ReportsPage.tsx` still sends `/dashboard/summary` without `view=today`) and Money use them.

**Not allowed vs failed** are two different answers:
- A section the user may not read: `null` and no `error`. Its block is hidden.
- A section that failed: `null` with `error: true`, logged with the section's name. Its block shows the failure
  state it has today: a notice with Retry for `summary`, the "signals failed" line for `signals`, a money part left
  out (never shown as 0).
- With permissions checked on the server, the client no longer makes the extra `/signals/low-stock` request.
- `Promise.allSettled`, no per-section time limit on purpose (a hung section delays the answer, as today).

**What each person sees:** exactly what their role allows, the same as now. Permissions are read on every request,
so a permission the owner gives or takes away shows on the next load. One small change: a Mühasib (no stock.view)
used to see the "signals failed" line; now that block is hidden.

Layout calls (`me`, `site-settings`, `inbox/count`, `plan`) serve every page and stay. The contract goes into
`openapi.yaml` first, reusing each old response schema; Zod and types are generated.

Result: Today opens with 6 calls instead of 15. Sign-in and role reads drop from 13 requests (me, inbox, plan and
Today's 10) to 4 (me, inbox, plan, today).

## Speed target (set before the build)
Measure on golden-gifts in the same browser: 5 cold and 5 warm loads of `/admin`, median time until the data is
complete. Record the "before" medians in this note before the API PR. Pass: 6 calls or fewer, warm median ≤ 1.4 s,
cold median ≤ 1.9 s. If it misses, the layout calls go to the owner as the next decision, not straight into code.
#467 does not touch Today: its sales tiles use `money/summary`.

## Rollout: two PRs, no fallback code (issue #890, `v1.1`)
1. **API PR (Tier M):** the route, its tests and the contract. After the merge, the owner says yes and it is
   deployed to Railway test. Then call `/admin/today` on Railway test by hand. Nothing in the store calls it yet.
2. **Store PR (Tier M):** the Today page reads `/admin/today` through one TanStack query
   (`["admin","today",storeId,userId,nonce]`, staleTime 0 as now); an admin write already invalidates every
   `["admin"]` key. Merge it only after step 1 is live. Owner check: open Today as owner and as a seller; both see
   the same tiles as before.
3. Rollback order: the store first, then the API. Rolling back only the API leaves Today blank.

## Edge cases
- Custom role with money.view but no counter.view: `moneyPlaces` has only `bank`, as now.
- Owner: every section. Menecer: all but `onboarding`. Satıcı, Kassir, Anbardar, courier: 403, as now.
- Paused store: GET, so the `admin_read` gate lets it through. Suspended store: the same as `/dashboard/summary` now.
- Empty shop: zeros, not `null` and not "—".

## Tests
- API unit: a role table (owner; money.view only; + counter.view; + stock.view; + stock.view without stock.adjust;
  + orders.view; Mühasib; courier 403; no money.view 403) returns exactly its sections; owner-only `onboarding`;
  one section throws and returns `null` + `error` while the others are filled; the Baku day boundary at 23:59 and
  00:01, including the 1st of a month.
- Integration (CI): owner and seller in one `createTestStore` store get the same numbers as the old routes; an empty
  store gives zeros; paused and suspended stores.
- Store unit: one request for Today; hidden vs failure state per section; no `/low-stock` call; an admin write
  refetches the today key (extends `admin-fewer-requests.test.ts`); Reports unchanged.
- Existing Today, dashboard, aged-holds, money and RBAC tests stay green or move with the code; E2E
  `admin-today-reports`, `jrn-003-owner-day`, `jrn-004-seller-shift`, plus a check that Today makes ≤ 6 calls.

## Alternative
Keep ten calls and reuse the role read across a burst: an API-side cache, which AGENTS.md rules out.
