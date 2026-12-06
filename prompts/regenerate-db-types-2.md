# Product specs get a real table: build round 2

Branch `chore/regenerate-db-types` is checked out. Read `AGENTS.md`, `supabase/AGENTS.md`,
`artifacts/api-server/AGENTS.md` and the approved design `docs/design-notes/product-specs.md` (all of it).
Round 1 (`8f6bb4e`) is done; build on it.

**Do not touch `artifacts/supabase-types/src/database.types.ts`.** The reviewer regenerates it from the
local database after your migration. Until then, `pnpm run typecheck` errors that name `product_specs`
are expected: write the code typed for the table in design §1.1, with no cast. Any other error is yours.
If a check conflicts with this prompt, stop and say so in your final message.

## Rules for this run
- No MCP tools. No `supabase`, `docker` or `psql` command, no database, no running server.
- Do not push, switch branches, stash, amend or rebase. No sub-agents. Read no `.env` file or secret.
- Change or add only the files named below. Write no notes file. Every new file stays under 200 lines.
- No `as any`, `@ts-ignore`, `@ts-expect-error`, `.skip(`, `.only(`, new cast or new dependency.
  Do not reformat lines you do not otherwise change.
- Commits `feat(db): ...`, `fix(products): ...` and `test(products): ...`, each ending with one trailer
  naming your model.

## (a) Migration `supabase/migrations/20261204090000_product_specs.sql`, design §1.1-1.2
Follow `supabase/migrations/20261202100000_order_admin_notes.sql` for style. One header comment, then:
`create table public.product_specs` with exactly the five columns of §1.1; `create index
product_specs_product_id_idx on public.product_specs (product_id)`; `enable row level security`; policy
`"ProductSpecs: public read"` `for select using (true)`; policy `"ProductSpecs: admin write"` `for all to
authenticated using (public.is_admin()) with check (public.is_admin())`;
`revoke all on table public.product_specs from public, anon, authenticated`; `grant select` to `anon,
authenticated`; `grant insert, update, delete` to `authenticated`. No `IF [NOT] EXISTS`, no TRUNCATE grant.

## (b) `artifacts/api-server/src/routes/products.ts`: restore `GET /products/:id/specs`
Insert before `export default router;` (line 116): the comment `// GET /api/products/:id/specs` and a
handler with `platformStatus("storefront_read")`, the same `id` normalisation as `/related`, and
`admin.from("product_specs").select("id, spec_key, spec_value, sort_order").eq("product_id", id)
.order("sort_order")`. No `__category` filter. On `error` return 500 `{ error: error.message }`;
otherwise `res.json(data ?? [])`.

## (c) Spec writes report failure; their casts go
`artifacts/api-server/src/routes/admin/products.ts`, design §1.5. On every `product_specs` call, replace
`(admin as any)` with `admin`, read `{ error }`, and on error return 500 `{ error: error.message }` before
`writeAudit` and the success response:
- create, line 113 (the insert);
- update, line 210 (the delete) and line 211 (the insert; keep delete-then-insert);
- duplicate, line 271 (the select, inside `Promise.all`; check `specsRes.error` after the 404 check)
  and line 310 (the insert).
Leave every other call in the file as it is.

`artifacts/store/src/pages/admin/ProductFormPage.tsx:57`: `(supabase as any).from("product_specs")` becomes
`supabase.from("product_specs")`. Nothing else in that file.

## (d) Tests, design §4
- `supabase/tests/product_specs.test.sql`, following `supabase/tests/order_admin_notes.test.sql` (same
  `begin`/`plan`/rollback shape, same way of making an admin and a customer, `insert into public.products
  (id, slug, price)` for the product). Assert: RLS enabled; no `TRUNCATE` for `anon` or `authenticated`;
  `anon` and the customer can select a spec row; `anon` gets `42501` on insert, update and delete (it
  has no grant); the customer gets `42501` on insert and changes 0 rows on update and delete (RLS); the
  admin can insert, update and delete; deleting the product deletes its specs.
- `artifacts/api-server/tests/product-specs-handler.test.ts`, following
  `order-admin-notes-handler.test.ts` (mocked `requireAdmin`, mocked `../src/lib/audit`, the router on an
  ephemeral port). The fake `admin.from(table)` returns a chainable builder where every method returns
  the builder, awaiting it gives `{ data: null, error: null }`, and `.single()`/`.maybeSingle()` give
  `{ data: { id: "p-1" }, error: null }`; for `product_specs`, `insert` gives
  `{ error: { message: "spec write failed" } }`. Test: `PATCH /admin/products/p-1` with body
  `{ slug: "s", price: 10, specs: [{ spec_key: "Color", spec_value: "Red", sort_order: 0 }] }` returns 500
  with that message and `writeAudit` is not called; the same request with no spec error returns 200.
- `artifacts/api-server/tests/product-specs.integration.test.ts`: sign in as the standing admin like
  `tests/serial/delivery-cost.serial.test.ts` (`loginTestUser(ORIGIN, "+994550000001")`), `POST
  /api/admin/products` with a unique slug and specs given with `sort_order` 1 then 0, expect 201, then `GET
  /api/products/<id>/specs` returns both, ordered by `sort_order`. Delete the product with the
  service-role client in `afterAll`.

## Definition of done
- Your commits change only the files above (`git show --stat` on each).
- `pnpm test:unit` and `pnpm run audit:invariants` pass; `pnpm run typecheck` fails only on `product_specs`.
  Quote the real final lines of each, and the typecheck errors, in your final message.
