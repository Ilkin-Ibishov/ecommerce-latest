# @workspace/supabase-types

Single source of truth for the Supabase database TypeScript types in the
monorepo. Both `@workspace/store` and `@workspace/api-server` consume the
generated `Database` type and the `Tables<>` row-type helper from this package
so the typed Supabase client (`SupabaseClient<Database>`) and
`Tables<"products">`-derived row types resolve to one schema definition.

## Exports

```typescript
import type { Database, Tables } from "@workspace/supabase-types";

// Typed client
import type { SupabaseClient } from "@supabase/supabase-js";
type Client = SupabaseClient<Database>;

// Row types
type ProductRow = Tables<"products">;
type OrderRow = Tables<"orders">;
```

`src/index.ts` re-exports the generated `Database` type and defines the
convenience helper:

```typescript
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
```

## Regenerating the types

`src/database.types.ts` is **generated — do not edit by hand**. Regenerate it
whenever a new migration in `supabase/migrations/` changes the schema.

### From the local rebuilt database

The file is the Supabase CLI's output for the database that this repository's migrations build, run
through the repository's `prettier`. Nothing in it is written by hand, and it has no header comment:
this README records how it is made. Run from the repository root in Git Bash, with Docker Desktop
running:

```bash
pnpm db:rebuild
pnpm exec supabase gen types typescript > artifacts/supabase-types/src/database.types.ts
pnpm exec prettier --write artifacts/supabase-types/src/database.types.ts
```

`pnpm db:rebuild` builds the local database from `supabase/migrations/`, so the types match the
repository and not a database that may be behind it. CLI 3.4.0 reads the local database by default;
its help for `gen types` lists no `--local` flag. Never point the generator at a hosted project. In
Windows PowerShell 5.1, `>` can write a byte-order mark, which is why the commands run in Git Bash.

The local generator emits no `__InternalSupabase.PostgrestVersion` entry, so the typed clients use
supabase-js's default PostgREST version. That changes only the typing of `maxAffected` and of spreads
over to-many relations, and the code uses neither.

Commit the regenerated file on its own, then fix the code to match it (never with a cast), and run
`pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants`. Stop the local stack afterwards
with `pnpm exec supabase stop`.

### Without Docker

Do not write this file by hand from SQL. `supabase/schema.snapshot.txt` lists the current schema for
reading, but the types must be generated.

## History

Until branch `chore/regenerate-db-types`, the file had been generated long before from the hosted test
project, before this repository's migrations could build the schema, and it had drifted. It listed the
tables `product_specs` and `otp_codes`, which no migration creates. `otp_codes` was renamed to
`otp_requests` in commit `d401f80`. `product_specs` was only ever created at runtime, by the SQL string
in `artifacts/api-server/src/routes/migration.ts`.
