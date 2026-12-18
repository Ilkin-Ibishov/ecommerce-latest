---
name: db-migration-safe
description: Safe workflow for authoring Supabase migrations and pgTAP tests in this repo. Use whenever adding a SQL migration, editing a view or plpgsql function, or writing tests under supabase/tests/.
---

# Safe DB Migration Workflow

Follow `supabase/AGENTS.md`:

1. Verify identifiers first (`schema-verifier` or grep `supabase/migrations/` and `supabase/archive/pre-baseline/`).
2. Timestamp strictly after the newest file: `ls supabase/migrations/ | sort | tail -n 5`.
3. One concern per file; no `IF EXISTS` / `IF NOT EXISTS` or `pg_*` skip checks.
4. Views (`CREATE OR REPLACE VIEW`): cast exact typmods (`::numeric(12,3)`) and append new columns last.
5. `RETURNS TABLE` functions: alias every table and qualify every column (output names are variables, avoiding 42702).
6. New tables: enable RLS, add tenant-scoped policies, and set explicit `anon`/`authenticated` grants.
7. `pgTAP` tests: use valid hex UUIDs (`0-9a-f`) and real columns.

Verify with a rolled-back `pg_temp` test, `pnpm db:rebuild --skip-api` (commit `schema.snapshot.txt`), and `pnpm run audit:invariants`.
