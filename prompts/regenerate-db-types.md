# Regenerated database types: fix the code that no longer typechecks

Branch `chore/regenerate-db-types` is checked out. Read `AGENTS.md`, `artifacts/api-server/AGENTS.md`
and `artifacts/store/AGENTS.md`.

The previous commit replaced `artifacts/supabase-types/src/database.types.ts` with the Supabase
generator's output for the schema the repository's migrations build. **Do not touch that file.** The
code is fixed to match the generated types, never the other way round, and never by casting.
The tables `product_specs` and `otp_codes` are gone: no migration creates either. Categories link to
products through `product_categories` (`product_id`, `category_id`), which the admin product routes
already write on create, update and duplicate.

If a check conflicts with this prompt, stop and say so in your final message.

## Rules for this run
- No MCP tools. No `supabase`, `docker` or `psql` command, no database.
- Do not push, switch branches, stash, amend or rebase. No sub-agents. Read no `.env` file or secret.
- Change only the four files named below. Write no notes file and no new test.
- No `as any`, `@ts-ignore`, `@ts-expect-error`, `.skip(`, `.only(`, new cast or new dependency.
- Do not reformat lines you do not otherwise change. Keep each response shape exactly as it is.
- One commit, `fix(types): follow the regenerated database types`, ending with one trailer naming your model.

## 1. `artifacts/api-server/src/routes/categories.ts`
- Line 8 says `using product_specs (workaround for missing product_categories table)`. Make it say the
  route uses `product_categories`.
- Lines 26-32 read `product_specs` rows with `.eq("spec_key", "__category").eq("spec_value", cat.id)`.
  Read `.from("product_categories").select("product_id").eq("category_id", cat.id)` instead, and build
  `allIds` from `product_id` as now. Rename the local `specs` to `links`.

## 2. `artifacts/api-server/src/routes/products.ts`
- Line 52's comment and line 57's comment name `product_specs`; make them name `product_categories`.
- Lines 58-62 (`catSpecs`): select `category_id` from `product_categories` where `product_id` = `id`.
  Line 66 builds `categoryIds` from `category_id`.
- Lines 69-75 (`siblingSpecs`): select `product_id` from `product_categories` with
  `.in("category_id", categoryIds).neq("product_id", id).limit(20)`. Lines 77-79 stay as they are, with
  the renamed variables (`catLinks`, `siblingLinks`).
- Delete the route `GET /products/:id/specs`, lines 118-129 (the comment line and the handler). Its table
  does not exist; `ProductPage.tsx` already treats a non-OK response as an empty list. Leave
  `export default router;` in place.

## 3. `artifacts/store/src/pages/admin/DashboardPage.tsx`
This is a data query change, not UI work.
- Line 133: `.gte("used_at", fromISO).lte("used_at", toISO)`. `coupon_usages` has no `used_at`; use
  `created_at` in both calls.
- Lines 237-259, revenue by category: replace the `product_specs` query
  (`.select("product_id, spec_value").eq("spec_key", "__category")`) with
  `.from("product_categories").select("product_id, category_id").in("product_id", productIdsInOrders)`.
  Rename `catSpecs` to `catLinks`; `catIds` and `prodToCat` take `category_id` where they took
  `spec_value`. Update the line 237 comment. Change nothing else in the block.

## 4. `artifacts/api-server/src/lib/audit.ts`
Line 61: `changes: (input.details ?? {}) as Json,`. The generated `audit_log.Insert.changes` is now
`NonNullable<Json>` (the column is `not null default '{}'`), and `Json` includes `null`. Change this
line's existing cast target from `Json` to `NonNullable<Json>`, and in the comment on lines 58-60 say it
matches the generated column type. This keeps the one cast the file already has; add no other.

## Definition of done
- `git grep -n "product_specs" -- artifacts/api-server/src/routes/categories.ts artifacts/api-server/src/routes/products.ts artifacts/store/src/pages/admin/DashboardPage.tsx` prints nothing.
- `git diff HEAD~1 --stat` lists only the four files above.
- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants` pass. Quote their real final
  lines in your final message.
