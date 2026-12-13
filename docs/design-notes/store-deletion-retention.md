# Design note: per-store deletion with 30-day retention

Status: approved by the owner's standing delegation (2026-12-06, "decide and continue"). Written 2026-12-07.
Closes "per-store hard delete" left open in `docs/archive/design-notes/multi-tenancy-t4-t5.md` §4 (4.4).

## Decision (owner delegated, coordinator recorded)
A cancelled store is **soft-deleted** first: storefront off, admin blocked, data kept 30 days, export available
(`GET /api/platform/store-export/:id`), super admin can restore. After 30 days a **purge** hard-deletes every row of that
store and its storage prefix `<store_id>/`. The default store `00000000-0000-4000-8000-000000000001` is never purged.

## What already exists (read in code)
Control plane `store_offboarding` + routes `offboard`, `export`, `restore`, `purge` (`routes/platform/offboarding.ts`) hold
the 30-day state machine, but they only touch control-plane records. Gaps this change closes:
1. `offboard` and `restore` set `platform_status` but never copy it to shared `stores.status` (storefront host gate and SEO read that column).
2. `purge` deletes CP rows only. Tenant data stays. It also lets a purge run during retention.

## Design
1. **Soft delete.** `offboard` calls `syncSharedStoreStatus(id, "disabled")` (shared `suspended`); `restore` syncs the restored status.
   Nothing new for the runtime: the status gate and host resolution already block non-`active` stores.
2. **Purge function** (migration `20261207270000`): `public.purge_store_data(p_store_id uuid) returns jsonb`, SECURITY DEFINER,
   `service_role` only. It refuses the default store, an unknown store, and any store whose `stores.status` is not
   `suspended`/`archived`. It deletes `WHERE store_id = p_store_id` from **every public table that has a `store_id` column**
   (found in `pg_attribute` at run time, so a future tenant table is covered without editing the function), except `stores` itself.
   The function owner owns the tables, so inside one transaction it runs `ALTER TABLE ... DISABLE TRIGGER USER` on them (ledger and draft
   guards), empties them child-first (next table = no remaining table has a foreign key to it; foreign keys stay on), then re-enables the triggers.
   `session_replication_role` was tried first; CI showed it is refused to the function owner.
   The `stores` row stays as an `archived` tombstone so the id and slug are never reused. `store_domains` rows are deleted, which frees the hostname.
   Rejected alternative: a hard-coded table list (drifts silently, a missed table leaks data).
3. **API step** `lib/platform/purge-store.ts`: call the function, remove objects under `<store_id>/` in
   buckets `product-images` and `site-assets` through the Storage API (never SQL), then delete the store's Auth users (found by their per-store email `<digits>.<store_id>@phoneauth.internal`). Idempotent: a retry after
   a partial failure finds nothing left and finishes.
4. **Routes.** `POST /platform/stores/:id/purge` (typed confirmation, as before) now also runs step 3 for stores linked by
   `shared_store_id` and answers 409 until retention has ended. New `POST /platform/offboarding/purge-due` (scheduler secret, like
   `metrics/poll` and `billing/run`) purges every linked store whose retention has ended. Scheduling it is an ops action (cron calling the endpoint).
5. **Not purged:** `messaging_credentials` are deleted with the rest (secrets); CP `audit_log` keeps its record that the purge happened.

## Migration safety
New function only, no data change: applies to an empty database and to one with rows. pgTAP `purge_store_data.test.sql` builds two stores,
purges one and asserts the other's rows are unchanged, plus the guard cases.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: every public table except `stores` has a `store_id` and the foreign keys have no cycle (both checked on the schema snapshot, 49 tables).
- Not verified: no local Postgres/Docker here, so the pgTAP test and the hand-edited snapshot are checked only by CI. Storage removal against real buckets not exercised.
