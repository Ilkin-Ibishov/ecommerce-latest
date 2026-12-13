# Design note: platform landing page and instant sign-up

Status: for review. Written 2026-12-06. Research: `/mnt/project-files/saas-landing-subdomain/plan-2026-12-06.md`.
Owner request (2026-12-06): pick working placeholders for brand, domain and prices; sign-up must open instantly,
with no manual approval; landing first, then sign-up. Do not buy a domain; use the Vercel test setup.

## 1. What is built, in PR order

| PR | Contents | Depends on |
|---|---|---|
| 1 | `platform-config.ts` (one file: brand, domain, prices, reserved slugs); static landing page (AZ/RU) shown when the host is the platform host; `vercel.json` host rewrite; sitemap and robots for the landing only | nothing |
| 2 | Sign-up API: `POST /api/public/signup` (slug check, OTP-verified phone, inserts `stores` + `store_domains`); sign-up form on the landing | PR 1, §3 decision |
| 3 | Host resolution: `GET /api/public/store-by-host`; storefront reads the store from the hostname; dynamic CORS from `store_domains` | PR 2 |

Each PR stays small and has its own tests. The landing is a new folder and touches no admin or storefront file.

## 2. One config file

`artifacts/store/src/lib/platform-config.ts` (new) holds brand name, platform domain, plan prices, trial days and
reserved slugs. All values are **placeholders**: brand "ShopNova", domain `shopnova.example`, plans 49/99/179 AZN
from `self-serve-store-creation.md` §5. While no domain exists the platform host is the Vercel URL and stores are
reached by `?store=<slug>` on it (no wildcard on `*.vercel.app`). Changing a value means editing this file only.
Update 2026-12-13: the brand is now Satio, in `landing/platform-config.json`, with its wordmark and favicon in `landing/img`
(see `docs/decisions.md`); the domain is still open.

## 3. The blocker: instant sign-up versus the approved security order

`shared-multi-tenancy.md` §7 says no database may hold a second real store until T5 passes, and no production store
opens before the security review. Reason (§2): `is_admin()` checks only `users.role = 'admin'`, so merged as it is,
**every store's admin would administer every store**, and the 92 policies are not store-scoped. An instant sign-up
that gives the new owner an admin account today would give a stranger admin rights over the first store's data.

The smallest version that is safe and still instant:

- **Instant:** sign-up creates `stores` (status `provisioning`) and a `store_domains` row, verifies the phone by
  the existing OTP, and shows "your store address is reserved" at once. The owner is recorded in a new
  `store_signups` table (store_id, phone, name, created_at). No `users` row, no admin role.
- **Cut:** the owner cannot log in to an admin of the new store, add products, or take orders until T2 (per-store
  identity and RLS) and T3 (store-bound API) pass. The new subdomain shows a "coming soon" page. Activation after
  T2/T3 is a status flip plus creating the first admin, done by the existing T5 flow.

Alternative: do T2 and T3 first, then sign-up is truly self-serve. That is weeks of work and was not estimated by T0.

## 4. Abuse controls (instant means no human gate)

One sign-up per verified phone; per-IP and per-phone rate limit; reserved and profane slugs refused; slug format
`[a-z0-9-]{3,30}`; stores stay `provisioning` (invisible, nothing indexed) until activation.

## 5. Not verified / Assumptions / Blocked

- Assumption: placeholder brand and prices only; no domain is bought.
- Not verified: Vercel Hobby allows a commercial landing; `has: host` rewrites on the test setup.
- Blocked: nothing, pending the §3 decision. New table names above are proposals; the migration will be checked
  with `schema-verifier` before any SQL is written. Migrations apply only to the test project, via SQL Editor.

## 6. PR 2 as built (2026-12-07)

`POST /api/public/signup/otp`, `GET /api/public/signup/slug-check`, `POST /api/public/signup` (reuse the OTP lib and
`authRateLimit`, 10 req/min per IP). A store is `provisioning`, its `slug.<PLATFORM_DOMAIN>` row is verified at once,
and `store_signups` (migration `20261207100000`) holds phone and owner name; one sign-up per phone (unique index).
No `users` row, no admin. The landing form (static HTML plus a small inline script, `apiBase` in
`platform-config.json`) is shown when `signupOpen` is true. Not verified: the hosted DB lacks `store_signups` until
the migration is applied; the integration test for `signup-rules` runs only in CI.
