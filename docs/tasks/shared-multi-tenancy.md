# One database and one deployment serve every store

Status: deferred — starts after S3a and S3b of `reproducible-database.md`. Owner approved §4 and §10 items 1–3 on 2026-11-30, the later launch included; the T0 result returns for review, and the platform domain (§10.4) is needed by T4.

Spec, 2026-11-30. Written by the architect.

Supersedes the "isolated until 8–10 stores" decision in roadmap item 26 and in
`reproducible-database.md` §8, and the per-store stack in `store-provisioning.md`. The
`.kiro/specs/shared-multi-tenancy/requirements.md` the roadmap cites is not in the repository.
Every name marked *(new)* is proposed here; all others were read in the code or the live catalog.

## 1. Why now

The owner wants any shop owner to create a store from a homepage. A store as its own Supabase,
Railway and Vercel stack costs money and minutes per sign-up. The roadmap deferred the shared model
partly because it means migrating live stores. There is no production store, so that risk does not
exist today and will after the first launch.

## 2. What it touches (measured 2026-11-30 on the test project and `main`)

| Area | Found |
|---|---|
| Tables | 51 in `public`, none with `store_id`; every one has RLS enabled |
| Policies | 92. 16 are `USING (true)`: 14 public reads, one for `authenticated` (`payment_methods`), one for `service_role` |
| API | 37 files call `getAdminSupabase()`, which bypasses RLS. About 432 `.from(` and 28 `.rpc(` calls, control-plane code included: an upper bound, not an estimate |
| Browser | 54 `.from(` calls in 26 files, subject to RLS |
| `SECURITY DEFINER` | 20 functions. `is_admin()` checks only `users.role = 'admin'`: merged as is, **every store's admin would administer every store** |
| Views | `product_variant_availability` and `product_variant_public_availability` lack `security_invoker`, so they run with their owner's rights |
| Append-only | triggers refuse `UPDATE` on `stock_movements` and `counter_sale_payments`: an `UPDATE` backfill cannot run |
| Single-store data | `site_settings`; `store_settings` (primary key `key`); `payment_methods` (primary key `code`); `counter_sale_number_seq`; three functions read the settings |
| Identity | phone is unique across the project; `/auth/otp/verify` finds users by phone alone; `handle_new_user` takes no store |
| Request context | the API reads no host or store from a request; `STORE_ID`, `ULTRAMSG_*` and `ALLOWED_ORIGINS` are process-wide |

## 3. The invariants that define this phase

> **Every row belongs to exactly one store, and no foreign key can join rows of two stores.**

> **The store a request names only selects public data. Access to anything else comes from the
> signed-in user's own store, never from a header, host, body or URL.**

> **A forgotten filter in a route returns nothing. It never returns another store's rows.**

## 4. Decisions to approve

**4.1 One account per store and phone (recommended), not one account across the platform.**
`store-whatsapp-sender.md` sends sign-in codes through each shop's own WhatsApp instance, so a shop
owner may be able to read the codes it sends. With a platform-wide account, the owner of shop A
could request a code for the admin of shop B, read it, and sign in as that admin. With per-store
accounts the code opens only an account in shop A. This also keeps each shop's customers private
and leaves `users.role` where it is. The cost: a person signs in to each shop separately.

- `users.store_id` *(new)*, `NOT NULL`; unique `(store_id, phone)` replaces `users_phone_key`.
- Auth users no longer carry `phone`, which is unique per project. Their internal address includes
  the store id; today it is `<digits>@phoneauth.internal`. Phone lookup, `find_auth_user_by_phone`
  and the `listUsers` recovery all become store-scoped.
- `handle_new_user` reads the store only from `raw_app_meta_data`, which only the server can write,
  never from `raw_user_meta_data`; with no valid store it refuses the sign-up. It also gets the
  fixed `search_path` it lacks today.
- OTP rows, attempt counts and rate limits are keyed by `(store_id, phone)`. A code for one store
  never verifies in another. Add a per-phone limit across stores against message flooding.
- Platform admins stay in the control plane and are never store users.

**4.2 The database enforces the store for API traffic too (recommended, after a spike).** Routes
use a role without `BYPASSRLS`, `store_api` *(new)*, through a short-lived token whose signed claim
holds the store. RLS for that role requires `store_id` to equal the claim. If the T0 spike shows
the hosted platform cannot support this safely, stop and return to review. The fallback is a
wrapper that adds the store to every query; it depends on code, not the database, and does not
meet the third invariant alone. Either way, a new invariant check permits `getAdminSupabase()`
only in a short, reasoned allow-list.

**4.3 How the store is chosen.**

- `stores` *(new)*: `id` (the same UUID as the control plane's `stores.id`), `slug`, `status`.
  `store_domains` *(new)*: verified host → store. Unknown, unverified and inactive hosts are refused.
- `current_store_id()` *(new)* returns the signed-in user's `users.store_id`. Policies for
  `authenticated` use it. A token used on another store's site is rejected.
- Anonymous browser reads send the store in a request header and RLS filters public rows by it. The
  header is untrusted and can reach only what any visitor of that store sees. With no header, no
  rows. A signed-in user's own store always wins over the header.
- Sessions stay on one host: no cookie is shared across `*.<platform-domain>`.

## 5. Data model

1. `store_id NOT NULL` on every `public` table except `stores`, child tables included. A catalog
   test fails for any table without it, so a new table cannot be missed.
2. Each parent gets unique `(store_id, id)` (or its natural key), and each store-owned foreign key
   includes `store_id`. This holds even for code that bypasses RLS. `ON DELETE` behaviour is kept.
   A trigger refuses any change to `store_id`.
3. These become unique per store: brand name, category and page slugs, coupon code, product slug
   and SKU, variant SKU, sale, receipt, reservation and stocktake numbers, and the one posted
   opening stocktake. Review every unique index in the design note. Keys scoped by a parent keep
   their shape.
4. Sale numbers come from a per-store counter row locked in the sale's transaction, not a global
   sequence. `site_settings` has one row per store; `store_settings` and `payment_methods` include
   the store in their keys.
5. Existing rows get the first store through `ADD COLUMN … NOT NULL DEFAULT '<uuid>'`, followed by
   `DROP DEFAULT`, so append-only tables need no `UPDATE`. Prove it on an empty and a filled database.
6. Ledger movements and the cached quantities they summarise always share one store and one
   transaction.

## 6. Code and infrastructure

- **RLS:** rewrite all 92 policies, with `WITH CHECK` on every write. Replace zero-argument
  `is_admin()` with `is_store_admin(store_id)` *(new)*, then drop it.
- **`SECURITY DEFINER`:** review all 20. A callable function receives the verified store and checks
  every referenced row; a trigger takes it from its row. Set `search_path` and explicit grants.
- **Views:** use `security_invoker` where it works. Any owner-rights view filters by store itself
  and has isolation tests.
- **API:** one middleware verifies the user and store and creates the store-bound client. It also
  replaces `STORE_ID`. CORS accepts verified store domains, not a process-wide list.
- **Caches, jobs and limits:** every key includes the store, including the `counters` map in
  `rate-limiter.ts`. Per-store quotas stop one shop from exhausting shared capacity.
- **Storage:** new objects go under `<store_id>/…`, and write policies check that prefix. Both
  buckets stay public, so nothing private may be put in them.
- **Messaging:** `store-whatsapp-sender.md` credentials are stored per store. Until it ships, each
  message must name the sending store. Revisit `telegram-staff-otp.md` for per-store accounts.
- **Storefront:** resolve name, theme, settings and locale from the host at run time. Remove the
  build-time `VITE_STORE_NAME`. Query-cache keys include the store.
- **Control plane:** it stays a separate database and deployment and remains the source of truth
  for billing and status; changes are copied to `stores.status`. The store API never holds a
  control-plane key. Replace the per-instance URLs, credentials and metrics calls.
- **Creating a store:** an idempotent, resumable operation across both databases. The store stays
  inactive until its settings, first admin and domain exist and its smoke test passes. A failed run
  never leaves a half-created store publicly reachable.

## 7. Slices and gates

| Slice | Contents | Gate |
|---|---|---|
| T0 | Spike on a local stack: the `store_api` role and token, the request header in RLS, per-store Auth users, the append-only backfill; confirm hosted support from current provider docs. Then the design note | Owner approves the design note |
| T1 | `stores`, `store_id`, foreign keys, uniqueness, numbering, backfill | Catalog checks pass; existing tests pass with one store |
| T2 | Identity, RLS, functions, views, storage | Database isolation matrix passes |
| T3 | Store-bound API client; every route, job and RPC moved to it | Route isolation matrix passes; service-role allow-list enforced |
| T4 | Storefront, settings, messaging, caches, domains | E2E passes with two stores on two hosts |
| T5 | Store creation and control-plane changes | Two stores created end to end; a failure after each step resumes safely |

Until T5 passes, no database may hold a second real store. No production store opens before the
independent security review (§8). Review each slice separately; no big-bang branch.

## 8. Tests that decide it

Two stores hold deliberately identical slugs, SKUs, coupon codes, numbers and phones.

- **Database:** for every table, as anonymous visitor, customer, staff, admin and `store_api`, try
  to read, insert, update and delete the other store's rows. Also try moving a row between stores
  and linking rows across stores. Each attempt must fail or affect no rows, and the same operation
  in the user's own store must behave as that role allows, so a test cannot pass because all access fails.
- **RPCs, views and storage:** the same matrix for every callable function, every view and upload path.
- **API:** derive the route list from the router, so a new route without a test fails. Use the other
  store's ids in path, query and body, and forge the host and store header.
- **Identity:** the same phone has an admin account in one store and a customer account in the other;
  codes and sessions do not cross over.
- **Concurrency:** simultaneous sales in both stores keep stock, costs and numbering separate.
- Existing tests are not deleted, skipped or weakened. Before production, an auditor with no part
  in the implementation reviews the whole isolation boundary.

## 9. Not in this phase

| Not built | Re-open when |
|---|---|
| One account across several stores | A safe platform-owned sign-in channel exists and owners ask for it |
| A separate database for one large customer | A customer's contract or load requires it |
| Automatic domain purchase | Owners stop bringing their own domain |
| Public sign-up page and billing | T5 is done; see `docs/planning/self-serve-store-creation.md` |

Before the first paying store: test restoring **one** store without rewinding the others, and test
per-store export and deletion. A whole-database restore cannot do this.

## 10. Owner decisions

1. **Approve 4.1** (per-store accounts). Choosing a platform-wide account means redesigning OTP first.
2. **Approve 4.2** in principle. The T0 result returns for review.
3. **Approve the launch order:** the first real store waits for T5 and the security review. This
   delays launch; the effort is not estimated until T0.
4. **Platform domain**, needed by T4.

## 11. Definition of done

Every gate in §7 and test in §8 passes on a database rebuilt by `pnpm db:rebuild`. Typecheck, unit,
integration, E2E and `audit:invariants` pass. Notes in `docs/audits/shared-multi-tenancy-notes.md`
hold the real command output, every changed test and the independent review's verdict.

## 12. Not verified

- Hosted support for the custom role and claims in 4.2, including signing-key handling and rotation,
  and for reading the request header in RLS (4.3). T0 tests both.
- Whether a shop owner can read sent codes in UltraMsg. 4.1 assumes they can.
- Whether Auth works with email-only users whose phone is kept only in `public.users`.
- Vercel wildcard and custom domain limits, and the DNS setup they require.
- Performance of store filters and composite keys. Measure before adding indexes beyond the keys
  and foreign-key support.
- The API and browser call counts come from text search. T3 replaces them with a reviewed list.
