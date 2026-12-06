# Design note: product specifications get a real table

Status: approved by the orchestrator, 2026-12-04. The owner decided to **keep** the specs feature
(2026-12-04, answer "Saxla"). This is not a phase: one table that the shipped UI already expects.

## 0. The problem (read in the code, 2026-12-04)

- The admin form (`ProductFormPage`) lets an admin type specs. `admin/products.ts` writes them to
  `product_specs` on create, update and duplicate (lines 113, 210-211, 271, 310, through `as any`) and ignores
  every error. The product page reads them through `GET /products/:id/specs`.
- No migration has ever created `product_specs`. Only a runtime SQL string in `routes/migration.ts` does, so
  every spec is lost without a message. The 2026-11-30 baseline, pulled from the test project, does not have it.
- Its `__category` rows were a workaround for a missing `product_categories` table. That table exists now, and
  branch `chore/regenerate-db-types` already moves the category reads to it.

## 1. Decisions

1. **New table `public.product_specs`.** It uses the names the code already writes:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`;
   - `product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE`;
   - `spec_key text NOT NULL`;
   - `spec_value text NOT NULL`;
   - `sort_order integer NOT NULL DEFAULT 0`;
   - an index on `product_id`.

   There is no unique key on `(product_id, spec_key)`, because the form does not prevent a repeated key. Add
   one only if that is wanted.
2. **RLS on, two policies, like `product_categories`:**
   - **public read:** `FOR SELECT USING (true)`, like `"Products: public read"`;
   - **admin write:** `FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())`.

   **Grants:** `REVOKE ALL` from `public`, `anon` and `authenticated`. Then `SELECT` goes to `anon` and
   `authenticated`, and `INSERT, UPDATE, DELETE` to `authenticated`. No `TRUNCATE`, which RLS does not filter.
3. **No `__category` rows.** Category links live only in `product_categories`. The read route excludes
   nothing special, and the admin writes store only what the form sends. No data exists to move.
4. **`GET /products/:id/specs` stays,** typed, reading the new table, ordered by `sort_order`. The deletion in
   `8f6bb4e` is reverted for this route only.
5. **Admin writes report failure:** create, update and duplicate check each `product_specs` error and return
   500 instead of success. The `as any` casts on these calls go, because the regenerated types have the table.
   Update stays delete-then-insert. If the insert fails, the error is reported. Making the two steps one
   transaction is not needed at this volume.
6. **Types** come from the generator only (see `order-admin-notes.md` §1.6 and the types README), regenerated
   after this migration.

## 2. Ordinary flow, and which earlier decisions it meets

- **Ordinary flow:** an admin saves a product with three specs. Its rows are replaced, and the product page
  lists them in order. Deleting the product deletes them. A shopper or `anon` can read specs, as they can read
  products, but cannot write.
- **Catalog import** (the 500 products, waiting on the owner): specs arrive through the same admin routes, so
  they are now kept.
- **`product_categories`** is the only category link. The stale demo scripts `fix-category-links.mjs` and
  `seed-catalog.mjs` still write `__category` rows. They are not run by CI or the seed, and are left alone.
- **`routes/migration.ts`** (`/admin/migrate`) still runs DDL at runtime against whatever project the server
  points at. Out of scope; recorded as a follow-up.
- **No tenant column:** `products` has none.

## 3. Before this reaches `main`

Like #56 and #57: it is stacked on #51, and the migration must be applied to the hosted test project first,
with the owner's login and a new approval.

## 4. Tests

- **pgTAP** `supabase/tests/product_specs.test.sql`:
  - RLS on, and no `TRUNCATE` for `anon` or `authenticated`;
  - `anon` and a customer can read but cannot insert, update or delete;
  - an admin can write;
  - deleting the product deletes its specs.
- **API:** a create with specs keeps them, and the read route returns them in order. A failed spec write
  returns 500, following the handler-test pattern in `order-admin-notes-handler.test.ts`.
