# Database backups (test project `ecommerce-warehouse`)

The Supabase free plan has no backups, so `.github/workflows/db-backup.yml` makes them.

- **When:** daily at 02:43 UTC, and on demand (Actions > DB Backup > Run workflow).
- **What:** `supabase db dump` of schemas `public`, `private` and `auth` (schema file and data file).
- **Check:** each run restores the dump into a scratch Postgres 17 and compares per-table row counts of `public` with the live DB. A mismatch fails the run.
- **Where:** gpg-encrypted (AES256) artifact `db-backup`, kept 30 days. The repo is public, so never upload an unencrypted dump.
- **Secrets:** `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`. The passphrase is also saved on the owner's PC; losing it makes every backup unreadable.

## Restore by hand
1. Download the artifact from the run page and unzip it.
2. `gpg --decrypt backup-YYYYMMDD.tar.gz.gpg | tar xz` (asks for the passphrase) gives `schema.sql` and `data.sql`.
3. Into an empty Postgres with the Supabase roles created: `psql -f schema.sql`, then `psql -c "set session_replication_role = replica" -f data.sql`.

## Not covered
- Storage bucket files (product images). Accepted risk for the trial; images can be re-uploaded.
- The control-plane database (`supabase/control-plane`). Add a second dump job when it gets its own hosted project.
