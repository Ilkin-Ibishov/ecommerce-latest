# Platform Plan payments page: builder notes

Design note `docs/archive/design-notes/platform-plan-payments.md`. Built by Claude under Ilkin's delegation.

## Gaps
### G-PPP-1: the platform owner has no screen to confirm transfers   status: ruled
- Found at: S15, gap G-S15-2.
- Blocks this slice: no
- Ruling: this page (`docs/decisions.md` 2026-12-14, rules §7).

## Blocked
- Nothing in the code.

## Assumptions
- Ilkin signs in to `/platform` with the control-plane login. That needs `VITE_CONTROL_PLANE_SUPABASE_URL` and
  `VITE_CONTROL_PLANE_SUPABASE_ANON_KEY` on the storefront build, the control-plane env on the API host, and his
  user in the control plane's `platform_admins` (control-plane SQL, #137). Until then the page shows the login
  and the service-token API call still works.
- The shop's display name is in `site_settings.store_name` (written at provisioning).

## Not verified
- The page against a live API and the control-plane login (no credentials here).
- The `site_settings` read in the list against a real database: typed by the generated database types and the
  pure name pick is unit-tested; the list route has no integration test (it needs the service token or a super
  admin session in CI).
- Tiers run here: typecheck, `pnpm test:unit`, `pnpm run audit:invariants`, and the API unit test
  `tests/unit/plan-invoices-list.test.ts`.

## Open items
- `PLAN_BANK_DETAILS` on the API host (Ilkin): for the pilot, the WhatsApp text, for example "Ödəniş üçün
  WhatsApp-a yazın: +994 …". Recorded in `docs/archive/audits/s15-plans-and-trial-notes.md` (open items).
- Platform login setup above (Ilkin, #137).
- The platform panel runs in English (`PlatformLayout` sets locale `en`); the az and ru texts exist for when it
  follows the browser language. Its nav links are plain text like the others.

## Audit (Claude reviewer, before the PR)
- Major, fixed: the confirm question said the plan starts at once; a renewal starts when the current paid period
  ends (S15 §5). It now says so, and the notice shows the placed dates.
- Minor, fixed: the reject question now says a store with no trial or paid time left pauses (stores from before
  plans never pause).
- Minor, fixed: the claimed list is sorted by claim time, oldest first, before the 200-row cut.
- Minor, fixed: a failed store-name read is logged.
- Minor, fixed: dates follow the app's locale.
- Kept: the nav label is plain English like its neighbours.
