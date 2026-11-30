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

### From the local database

Run from the repository root, with Docker Desktop running. Build the database from the migrations
first, so the types match the repository and not a database that may be behind it:

```bash
pnpm db:rebuild
pnpm exec supabase gen types typescript > artifacts/supabase-types/src/database.types.ts
```

CLI 3.4.0 uses the local database by default, and its help for `gen types` lists no `--local` flag.
The command was checked against that help only; it has not been used to regenerate this file.
Review the diff before committing it: the committed file came from the hosted project (see below), so
the first local run may also change or remove unrelated types. In Windows PowerShell 5.1, `>` can
write a byte-order mark; use Git Bash.

After regenerating, re-add the file header comment documenting the method, then
run `pnpm run typecheck` and `pnpm run test` to confirm the workspace stays
green.

### Without Docker

Do not write this file by hand from SQL. `supabase/schema.snapshot.txt` lists the current schema for
reading, but the types must be generated.

## How the current file was generated

The committed `src/database.types.ts` was generated from the **live schema**
(equivalent to `supabase gen types typescript`) because the local `supabase`
CLI binary was not installed. It came from the hosted
project, before this repository's migrations could build the schema, so it may
not match `supabase/schema.snapshot.txt`. For example, the snapshot has no
`product_specs` table. When it was generated, it included tables and columns
missing from the old `schema.sql` (for example `products.brand`, `product_specs`,
`pages`, `page_translations`, `site_settings`, and `banners`).
