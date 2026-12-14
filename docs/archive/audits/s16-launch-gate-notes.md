# Slice S16 launch gate: builder notes

Spec `docs/archive/tasks/s16-launch-gate.md`. Verdict `docs/archive/audits/s16-isolation-review.md`. Decisions:
`docs/decisions.md` (2026-12-14, S16). Issues: #168, #229, #230; open findings #364 to #367.

## Gaps
- The smoke test ran on the local stack only. Criterion 10 says the production run is the owner's: it needs the paid
  Supabase project, the domain with a wildcard, the Railway and Vercel settings and three fresh phones
  (`docs/knowledgebase/production-setup.md`). #168 and #230 stay open until it passes there.
- There is no API route that lists orders for the admin; the admin page reads Supabase with the owner's session. The
  smoke test checks the order through `/admin/orders/export?q=<id>` and, when given the anon key, the same Supabase
  read the admin page makes.
- Signing up a store locally needs the control plane running (`supabase/control-plane`), because activation registers
  the store there.

## Blocked (owner)
- Paid Supabase project and its Auth setting (email sign-ups off), domain #138 and wildcard DNS, Vercel Pro, Railway
  Hobby, production variables (#136), purge-due secrets (#135), control-plane SQL (#137), the real-phone smoke run.

## Assumptions
- Every per-store Auth user the server made carries its store in `app_metadata` (all four places that create one write
  it). A user without it can no longer sign in; the preflight counts such users.
- The test deployment on Railway runs as production without `PLATFORM_DOMAIN`, so missing recommended settings only
  warn.

## Not verified
- The preflight against a hosted project (none exists for production; the test project was not touched).
- WhatsApp delivery of codes: locally the smoke test reads the code from the API's development log.

## Local smoke run (criterion 10), 2026-12-14
Local stack (store and control-plane databases, API in development with `MULTI_TENANT_ACTIVATION=1`, codes read
from the API log), two runs in a row with fresh stores; the last one:
```
PASS signup-store-a
PASS owner-sign-in
PASS product-stock-coupon
PASS shopper-cod-order
PASS owner-sees-order
PASS stock-held
PASS second-store-isolated
PASS unknown-host
```
The smoke checks what a shop and shopper see. That the order, its hold and the coupon use land in one transaction is
covered by pgTAP (`place_order*.test.sql`, `reservations.test.sql`), not by the smoke.

## Sizes
- `20261217100100_s16_rpc_store_asserts.sql` is 294 lines: it copies four whole function bodies (the rule is to replace
  a function from its latest definition); only five lines are new.

## Known limits left
- A2 fix: an Auth user made by someone else at a phone's address now blocks that phone's sign-in (500, logged) until it
  is deleted by hand. The runbook says how; with sign-ups off in production nobody can make one.
- A view that is dropped and recreated, or a new `serial` sequence, also gets no browser-role grants by default now;
  the migration must grant them (the pgTAP and app tests fail otherwise).
- The API refuses to start when `VITE_SUPABASE_URL` and `SUPABASE_URL` (or the anon keys) differ. The test host sets
  both URLs to the test project, so it is not affected; not checked on Railway itself.

## Audit
- Adversarial audit 2026-12-14: FIX, no blockers, 1 major and 7 minor, 7 nits. Fixed: notes lacked the smoke output
  (major); preflight now runs in `BEGIN READ ONLY` and keeps the password out of psql's arguments; checks MAINTAIN
  and sequence UPDATE; the start-up check refuses differing `VITE_*`/plain Supabase settings and treats only "1" as a
  rate limit switched off; the runbook covers Windows, `MULTI_TENANT_ACTIVATION=1` for the smoke, keeping the Email
  provider on and removing a squatted Auth user; the smoke says when the optional order-list read is skipped.
  Left as is: store_api may call `find_auth_user_id_by_email` for any store (the server is the only store_api caller);
  the reviewed SECURITY DEFINER list lives in both the pgTAP test and the preflight (each says to change both); no
  separate design note (the spec and this file carry the design).
