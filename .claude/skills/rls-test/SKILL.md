---
name: rls-test
description: "Template for a test that proves row level security on a table really holds: a positive control, a refusal for anon and for another store, and a check that the test goes red with RLS off. Use when adding a table, a policy, a grant or a view, or when a review asks whether RLS is tested."
---

# Testing RLS so that it can fail

The API uses the service role and filters by store itself, so API tests stay green when RLS is off. In the
Dec 21 audit (#574) `alter table … disable row level security` on `users` or `orders` left every other
integration test green while the anon key read every row. A policy test must read the table the way a browser
does, and it must be seen to fail.

## Where it goes

- **pgTAP, always** (`supabase/tests/<table>_rls.test.sql`): fast, local, tests the database itself. Models:
  `store_isolation_policies.test.sql` (anon by `x-store-id` header) and `variant_staff_rls.test.sql`
  (staff, customer and owner JWTs).
- **PostgREST with the anon key, when the browser reads the table** (`api-integration`): model
  `artifacts/api-server/tests/rls-direct-reads.integration.test.ts`, in a store of its own (`createTestStore`).

## The cases

For each role that can reach the table (`anon`, a customer, a staff member, the owner):

1. **Positive control:** the role that should see a row sees exactly it. Without this an empty result can mean
   a broken query, not a refusal.
2. **Other store:** the same role with store B's header or user sees nothing of store A.
3. **No header:** anon without `x-store-id` sees nothing.
4. **Writes:** each write the role must not make fails with `42501` (or returns 0 rows), and the row is unchanged
   afterwards (read it back).
5. **Views and functions:** a view runs as the caller (`security_invoker`); a `SECURITY DEFINER` function checks
   the store and role itself. Test through them too.

pgTAP setup: `set local role anon|authenticated`, `set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}'`,
`set local request.headers = '{"x-store-id":"<uuid>"}'`. UUIDs in hex only. Wrap in `begin; … rollback;`.

## Prove it can fail

Before you commit, break what it guards and watch it go red:

```sql
alter table public.<table> disable row level security;   -- or drop the policy
```

Run the test (`pnpm exec supabase test db`), see it fail, put RLS back. Write in the PR which cases went red.
A test that stays green with RLS off is not an RLS test.

## Remember

- `authenticated` is every signed-in shopper, not only staff. A grant to it is a grant to the public.
- `scripts/audit/rules/rls-on-new-tables.mjs` checks only that RLS is enabled, not that a policy is right.
- A new way across stores (a new header, host or role) gets a row in `docs/tests/store-isolation-matrix.md`.
