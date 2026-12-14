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

## Audit
- Pending.
