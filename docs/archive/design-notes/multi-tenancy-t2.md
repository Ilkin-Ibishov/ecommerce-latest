# Design note: multi-tenancy T2, database isolation

Status: PR 1 (helpers) ships with this note; later PRs follow the order in §6. Written 2026-12-06.
Basis: `docs/archive/design-notes/shared-multi-tenancy-t0.md` (spike passed, GO on `store_api`),
`docs/archive/tasks/shared-multi-tenancy.md` §4. Owner wants multi-tenancy finished, with no per-instance shortcut.
Deviation from `AGENTS.md`: the note and PR 1 go out together, because the API thread is blocked on the helpers
and they are additive. The owner delegated merging (2026-12-07 memory note); later PRs are small and independent.

## 1. Who the database sees

| Caller | DB role | Store comes from |
|---|---|---|
| Browser, signed out | `anon` | `x-store-id` header (untrusted, public rows only) |
| Browser, signed in | `authenticated` | `users.store_id` of `auth.uid()`; header and claims ignored |
| API route | `store_api` (new, NOBYPASSRLS) | signed `store_id` claim of a 60 s ES256 token the API mints |
| Platform / migrations | `service_role`, `postgres` | none; must pass `store_id` explicitly |

## 2. Role
`store_api` is NOLOGIN, NOINHERIT, NOBYPASSRLS and granted to `authenticator`. Table grants and policies for it
arrive with the RLS PRs; until then it can read nothing, so adding it is safe.

## 3. Helpers (PR 1, additive)
- `jwt_store_id()`, `header_store_id()`: parse the claim or header to a uuid, `NULL` when missing or malformed (no 500).
- `current_store_id()`: SECURITY DEFINER, picks the source by the JWT `role` claim (table above); `NULL` for any other role.
  It reads the claim rather than `current_user` because SECURITY DEFINER RPCs change `current_user`.
- `is_store_admin(p_store_id)`: signed-in user is `role = 'admin'` **and** `users.store_id = p_store_id`.
- `is_admin()` stays until no policy uses it; the last PR drops it.
- All four: fixed `search_path = ''`, EXECUTE revoked from PUBLIC and granted to anon, authenticated, store_api, service_role.
Policy shape for the RLS PRs: `store_id = current_store_id()` on every operation, `WITH CHECK` on every write, and
`is_store_admin(store_id)` for admin-only tables. Public-read tables keep their existing filters plus the store test.

## 4. What T2 covers, mapped to the checklist
2.2 helpers (PR 1) · 2.1 RLS rewrite, split by domain (catalog, orders, inventory, content/settings, users/audit) ·
2.6 SECURITY DEFINER RPCs take the store from the row they touch (or `current_store_id()`) and refuse a mismatch ·
2.7 view `security_invoker` check · 2.8 storage `<store_id>/…` prefix plus policies and moving existing objects ·
2.3 `handle_new_user` reads the store only from `raw_app_meta_data`, refuses without one · 2.9 drop `store_id DEFAULT`
(last, after the API passes `store_id` on every write) · 2.10 isolation matrix (pgTAP: each table × anon/customer/admin/
store_api, store A against store B). 2.4/2.5 (Auth email, OTP key) are API-side and belong to the API thread.

## 5. Risks and trade-offs
- Policies call `current_store_id()` once per row check. It is STABLE and tiny; at hundreds of SKUs this is fine, no caching.
- Dropping the DEFAULT before the API sends `store_id` breaks writes, so it is the last PR and needs the API thread's go.
- Hosted: `CREATE ROLE` and `GRANT store_api TO authenticator` are supported on Supabase; Ilkin applies SQL in the Editor.
  ES256 verification of API-minted tokens on the hosted project is still **not verified** (T0 note); smoke-test before T3 merges.

## 6. PR order
1 helpers + role · 2 catalog RLS · 3 orders RLS · 4 inventory RLS · 5 content/settings/users/audit RLS ·
6 RPCs · 7 views + storage · 8 `handle_new_user` · 9 isolation matrix · 10 drop DEFAULTs and `is_admin()`.

## 7. RLS approach (PR 2), a change from §4
Rewriting about 100 policies by hand is large and easy to get wrong. Instead each of the 53 tenant tables gets one
**RESTRICTIVE** policy `store_isolation` (anon, authenticated: `store_id = current_store_id()` for USING and WITH CHECK).
Postgres ANDs it with the existing permissive policies, which keep saying who may act. `is_admin()` therefore becomes
store-bound without touching those policies; they are tidied or dropped in the last PR. `store_api` gets one permissive
`store_api_scope` policy and DML grants. `counter_sale_payments` is a ledger: read-only policy and SELECT-only grant (invariant).
`store_counters`, `store_domains`, `store_signups` stay service-only. The migration is long because it is one generated,
repetitive statement block per table; splitting it would only scatter the same three lines.
**Rollout dependency:** anonymous browser reads need the `x-store-id` header. The storefront Supabase client must send it
(PR 3) before this migration is applied to the hosted DB, or the live test shop shows no data.

## 8. RPCs and writes (PR 4), a change from §4 item 2.6
Re-emitting 20 large definer functions would be a big, risky diff. Instead: (a) trigger `trg_guard_store_api_write` on all 53
tables: when the JWT role is `store_api`, any insert, update or delete whose `store_id` differs from `current_store_id()`
raises 42501, even inside SECURITY DEFINER code that skips RLS; (b) `assert_row_in_store` / `assert_rows_in_store` added to the five
admin RPCs that read or copy rows by id (the only ones where a foreign id could leak data; the migration is long because it
copies those four function bodies plus one guard line); (c) stock and margin reports become SECURITY INVOKER so RLS filters them;
(d) `GRANT EXECUTE` of the service-only RPCs to `store_api`. Inserts that rely on the column DEFAULT keep working until PR 8
swaps the DEFAULT for `current_store_id()`, which also makes a store-less write fail instead of landing in the first store.
Cross-store parents are already refused by the T1 composite foreign keys.

## 9. Views and storage (PR 5)
`private.public_variant_availability()` was SECURITY DEFINER and returned every store's variants to anon; it now filters to the
caller's store (service_role with no store still sees all, until the API moves to `store_api`). `product_variant_availability`
becomes security_invoker. Storage: RESTRICTIVE insert, update and delete policies on `storage.objects` for the two public buckets
require the first path segment to equal `current_store_id()`. Decision: existing objects are **not** moved. Supabase storage keys
are tied to `name`, so renaming rows in SQL would orphan files; moving needs the storage API plus rewriting stored URLs, which is a
separate one-off task. New stores write only under their own uuid, so they cannot collide with the legacy files. The API (service
role) must add the `<store_id>/` prefix itself: API thread.

## 10. The API's service-role path (PR 6), a change from §1
The API thread built its store scoping on the service-role client (code filters), not on `store_api` tokens. So the database now
also protects that path: a service-role request that sends `x-store-id` gets `current_store_id()` = that header (only the API holds
the service key, so it is trusted). The write guard and the row asserts then apply to it too, so a route bug cannot modify another
store's row, even through an RPC. Service role **without** the header is unchanged (platform jobs, migrations, tests).
Consequences for later steps: the column DEFAULT swap to `current_store_id()` works for RPCs and routes as long as the header is
sent; reports (SECURITY INVOKER) bypass RLS under service role, so PR 7 reads tenant tables through `tenant.*` filtered views.
`reservations_view` gains `store_id` as its last column.

## 12. Activation (PR 8)
The API now sends `x-store-id` on every service-role request (T3 done, route matrix green). Therefore: (a) the `store_id` default
becomes `default_store_id()` = the request's store; with no store it is NULL and NOT NULL refuses the write. Direct database sessions
with no JWT context at all (migrations, SQL Editor, pgTAP) still fall back to the first store, so tooling keeps working;
PostgREST traffic can never land in the first store by accident. (b) The seven report RPCs and `search_products` read only the
request's store: reports are owned by `store_api` and run SECURITY DEFINER, so RLS applies to their bodies; `search_products` got an
explicit store filter. A service-role call without the header now returns nothing. (c) `is_admin()` is **not** dropped: the
restrictive `store_isolation` policies already confine every policy that calls it to the caller's own store, so it behaves as
"admin of my store"; replacing it would only churn 21 policies. `find_auth_user_by_phone` stays with the auth thread.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: `users.role = 'admin'` is the only admin level the policies need (matches `is_admin()`); the API mints
  `store_api` tokens with claim names `role` and `store_id` as in the T0 spike.
- Not verified: migrations not applied to a real Supabase stack here (no Docker). Helper SQL was run on a scratch
  Postgres 16 with stubbed `auth.uid()` and roles: store_api claim, malformed claim, authenticated customer with forged
  claim and header, admin of another store, anon header good/bad/missing all gave the expected result. The pgTAP file
  `supabase/tests/store_context_helpers.test.sql` and the hand-edited `schema.snapshot.txt` are checked only by CI.
- Tests deleted, renamed or weakened: None.
