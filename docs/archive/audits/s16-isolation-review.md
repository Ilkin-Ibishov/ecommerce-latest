# S16 store isolation review: verdict (issue #229)

Verdict: **PASS after fixes.** Two independent reviewers (one for the API, one for the database), fresh sessions with
no part in building the code, read the store boundary on 2026-12-14 against `main` at `7dd234c`. The API reviewer
said BLOCK and the database reviewer said FIX; every P0 and P1 finding is fixed in the S16 PR with a test, and each
P2 or P3 left open has an issue. The 2026-12-08 audit (`store-isolation-audit-2026-12-08.md`) and its fixes (#234,
#237, #238, #239) still hold.

## Findings and what happened

| Id | Finding | Severity | State |
|---|---|---|---|
| A1 | `GET /admin/inventory/availability` used the service-role client, and the view `product_variant_availability` had no store filter, so a seller of any store saw every store's stock | P1 (P0 once self-serve stores open) | Fixed: the view filters by `current_store_id()` (migration `20261217100000`), pgTAP `s16_launch_gate` |
| A2 | With email sign-up open in Supabase Auth, anyone with the anon key could make an Auth user at a store's internal phone address with a password; the first OTP sign-in adopted it and the maker could then sign in as that person | P1 (only if email sign-up is open) | Fixed: only users whose `app_metadata` names the store in their address are adopted (`20261217100300`, `routes/auth.ts`); runbook says to turn email sign-ups off |
| A3 | `/platform/notifications` admin proxy runs without a store (500 in production) | P2 | Open: #364 (no data flows today) |
| A4 | Platform sign-up codes live in the first store's OTP space and go out with its sender | P3 | Open: #365 |
| A5 | Per-phone auth rate limit is shared by all stores | P3 | Open: #365 |
| A6 | `GET /bootstrap/status` says whether a store has an owner yet | P3 | Open: #366 |
| A7 | `set_pickup_order_delivered` missing from the RPC registry, so pickup hand-over failed with 500 in every store | functional P1 | Fixed: registered in `lib/store-rpc.ts`; new unit test checks every RPC the API calls is registered |
| D1 | `set_order_delivery_fee` read another store's order | P1 (practical P2) | Fixed: store assert (`20261217100100`) |
| D2 | `set_user_role` read and locked another store's user | P1 (practical P2) | Fixed: store asserts (`20261217100100`) |
| D3 | `place_order` did not check the coupon's store | P2 | Fixed: store assert (`20261217100100`) |
| D4 | Legacy stock writers found another store's variant, so an id's existence leaked through the error | P3 | Fixed: lookups see the request store only (`20261217100400`) |
| D5 | `lock_courier_line` checked the owner role without the store | P3 | Fixed: store assert (`20261217100100`) |
| D6 | A service-role call without the `x-store-id` header switches off the database backstops | P2 (defense in depth) | Open: #367 |
| D7 | Default privileges gave new tables, sequences and functions to anon and authenticated | P2 | Fixed: default privileges revoked for public and private (`20261217100200`) |
| D8a/b | anon and authenticated held TRUNCATE (46 tables) and sequence UPDATE | P3 | Fixed: revoked (`20261217100200`), pgTAP checks none remain |
| D8c | A Supabase Auth sign-up with no store lands in the first store as a customer | P3 | Open: #366; runbook turns email sign-ups off |
| D8d | `find_auth_user_id_by_email` answered for any Auth user | P3 | Narrowed by the A2 fix |
| D8e | `private.category_is_visible` answers for any store's category | P3 | Open: #366 (`private` is not exposed through PostgREST) |

## Checked and found sound
- All 86 tables with `store_id` have row level security, a restrictive `store_isolation` policy and composite
  foreign keys with the store; platform tables grant nothing to the browser roles; every public view runs as the caller.
- Every route outside `/platform` resolves the store from the host before it reads; the store-scoped client refuses an
  RPC that is not registered; `x-store-id` sent by a browser is ignored.
- SECURITY DEFINER functions the browser roles can call are the five reviewed ones (pgTAP and the preflight check this).

## Not checked
- The hosted production project, which does not exist yet: the preflight script (`scripts/launch/preflight.mjs`) runs
  the same checks there once it is created (`docs/knowledgebase/production-setup.md`).
- Storage bucket policies beyond the store prefix test (`storage_store_prefix.test.sql`).
