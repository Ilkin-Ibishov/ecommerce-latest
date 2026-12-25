# Database backups and restores

The Supabase free plan has no backups, so `.github/workflows/db-backup.yml` makes them (test and production projects).

- **When:** daily at 02:43 UTC, and on demand (Actions > DB Backup > Run workflow).
- **What:** `supabase db dump` of schemas `public`, `private`, `control_plane` and `auth` (schema file and data file).
- **Check:** each run restores the dump into a scratch Postgres 17 and compares per-table row counts of `public` and `control_plane` with the live DB. A mismatch fails the run.
- **Where:** gpg-encrypted (AES256) artifacts `db-backup` (test) and `db-backup-production`, kept 30 days. The repo is public, so never upload an unencrypted dump.
- **Secrets:** `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`; production also `PROD_SUPABASE_PROJECT_REF`, `PROD_SUPABASE_DB_PASSWORD`. Without them the production job skips and still shows green. The passphrase is also saved on the owner's PC; losing it makes every backup unreadable.
- **CLI install:** `supabase/setup-cli` resolves `version: latest` through the GitHub API. Without `github-token` it calls the API unauthenticated and can hit the shared runner rate limit; that is why the Dec 20, 2026 backup failed. Keep `github-token: ${{ github.token }}` on every `setup-cli` step.
- **Failed run:** GitHub emails the owner. Rerun it from Actions > DB Backup the same day, so no day is missing.

## Restore by hand
1. Download the artifact from the run page and unzip it.
2. `gpg --decrypt backup-YYYYMMDD.tar.gz.gpg | tar xz` (asks for the passphrase) gives `schema.sql` and `data.sql`.
3. Into an empty Postgres with the Supabase roles created: `psql -f schema.sql`, then `psql -c "set session_replication_role = replica" -f data.sql`.

## Not covered
- Storage bucket files (product images). Accepted risk; images can be re-uploaded.

## Restore one store

Use this when one store lost data (a bad import, a wrong delete) and the others must not move. A whole-database restore rewinds every store, so never do that for a single-store problem. The purge function and export route: `supabase/migrations/20261207270000_purge_store_data.sql`, `artifacts/api-server/src/routes/platform/store-export.ts`.

Rule: restore into a scratch database, copy only the rows with `store_id = <STORE>`, never write into the live database from the dump directly. Never run this against production without the owner present.

### 0. Decide the scope
- Note `STORE` (uuid from `public.stores`) and the time the data was last good.
- Take a fresh export of the store's current state first (super admin: `GET /api/platform/store-export/<STORE>`, saves NDJSON). It is the way back if the copy goes wrong.
- If the store was purged on purpose (`purge_store_data`), stop: purge is irreversible by design and the store's storage files and Auth users were deleted too (section 5).

### 1. Restore the backup into a scratch database
Never the live project. A throwaway local Postgres 17 with the Supabase roles is enough (the same way the backup job verifies a dump).
Follow "Restore by hand" above with the `db-backup` artifact from the last good day, into `$SCRATCH_URL`. Then check it is the right day: `select count(*) from public.orders where store_id = '<STORE>'` and the newest `created_at`.

### 2. Find the store's tables
Tenant tables are the ones with a `store_id` column (this is also how `purge_store_data` finds them). On the scratch database:
```sql
select c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attname = 'store_id' and not a.attisdropped
where n.nspname = 'public' and c.relkind = 'r' order by 1;
```
`public.stores` holds the store row itself; the live row normally still exists, so leave it.

### 3. Copy the rows
Order matters: parents before children (the reverse of purge). Export from scratch, import into the target with triggers off for this one transaction only on a branch or staging copy of the target, never by weakening production guards.
1. For each table in parent-first order: `\copy (select * from public.<table> where store_id = '<STORE>') to '<table>.csv' csv header` on scratch.
2. In the target, inside one transaction per table: delete the store's rows only if you are replacing them (`delete from public.<table> where store_id = '<STORE>'`), then `\copy public.<table> from '<table>.csv' csv header`.
3. Ledger tables (`stock_movements`, and others guarded by append-only triggers) refuse deletes and updates. Restore them only into a store that has no rows there, or restore the missing range and stop; do not delete and reload a ledger.
4. `auth.users` rows are not tenant tables. Restore the store's `public.users` rows only after their Auth users exist: per-store Auth users have emails `<digits>.<STORE>@phoneauth.internal`; copy those `auth.users` rows from scratch first.
5. Reset any counters that sit outside the copy (`store_counters`) to at least the restored maximum.

### 4. Verify
- Row counts per table in the target equal scratch for `store_id = '<STORE>'` (for a replace) or are at least as large (for a fill-in).
- Count rows of another store before and after: they must not change. Example: `select count(*) from public.orders where store_id <> '<STORE>'` recorded before step 3 and compared after.
- Export the store again and diff against the step 0 export.
- Open the storefront and admin for the store.

### 5. What a backup does not hold
- Storage files (`product-images`, `site-assets`, folder `<STORE>/`). They are listed under "Not covered" above. Product image rows will restore but point at missing files; ask the shop to re-upload, or recover files from a bucket copy if one was taken.
- Messaging provider tokens are not in exports; they live encrypted in `messaging_credentials` and are in the dump only.
- A purged store: database rows, files under `<STORE>/` in both buckets and its Auth users are deleted by `purgeSharedStore`. Only a backup taken before the purge can bring the rows back, and not the files.

### Proof that purge and export stay inside one store
- Export: `artifacts/api-server/tests/unit/store-isolation-drill.test.ts` (two stores, no row or marker of B in A's export).
- Purge, database: `supabase/tests/purge_store_data.test.sql` (another store keeps every row; runs in CI).
- Purge, storage: the same unit test (A's objects removed in both buckets, B and a look-alike prefix kept). Verified with mocks only; a run against a real bucket is not done.
