# Design note: product variants — Phase 4 (lifecycle & media)

Epic #754. Prior phases on `feat/product-variants-754`: [product-variants.md](product-variants.md).

## Scope

1. **Atomic `is_default` switch** (`set_default_variant` RPC).
2. **Variant archive / restore** (`product_variants.archived_at` + DB/API/UI guards).
3. **Variant media** (`product_images.variant_id`, admin assignment, storefront gallery filtering).

No `has_variants` flag; stock stays on `product_variants` via `stock_movements`.

## Verified Baseline

- `product_variants` has `idx_product_variants_single_default` (`product_id WHERE is_default = true`),
  unique `(store_id, id)`, no archive column, and public read `using true` (store-isolated).
  `PATCH /admin/variants/:id` updates `is_default: true` directly without demoting the old default,
  failing with `23505`.
- `product_images` has `(id, store_id, product_id, url, alt_text, sort_order, source)` — no
  `variant_id` — and `MAX_IMAGES_PER_PRODUCT = 5` (`product-images-shared.ts`).
- `ST219..ST223` are free (`ST200..ST205`, `ST215..ST218` used).
- `counter_lookup` returns all variants without archive filtering.
- `PATCH /admin/products/:id/price` keeps `products.price` synced with the `is_default` variant.
- Docker `29.1.5` is available locally for `pnpm db:rebuild --skip-api` and pgTAP.

## Migrations (one concern each)

Both apply cleanly to empty DB and existing rows (existing variants stay active, existing images
stay product-wide with `variant_id = NULL`).

1. **`_variant_lifecycle.sql`:**
   - Add `product_variants.archived_at timestamptz` + index `(product_id, sort_order) WHERE archived_at IS NULL`.
   - Trigger `trg_guard_variant_lifecycle` (`BEFORE INSERT OR UPDATE OF archived_at, is_default`):
     block archiving `is_default` (`ST219`), archiving with active `reservations` (`ST220`), or
     marking archived variant `is_default` (`ST221`).
   - Guard `order_items` insert against archived variants (`ST222`).
   - Atomic `public.set_default_variant(p_variant_id uuid)` (`SECURITY DEFINER`, `search_path = ''`,
     `current_store_id()` scoped, `FOR UPDATE` on siblings): refuse archived (`ST221`), demote old
     default, promote target, sync `products.price`.
   - Update `counter_lookup` and `private.public_variant_availability()` to skip
     `archived_at IS NOT NULL` (keeping `product_variant_public_availability` typmods intact). Keep
     `product_variant_availability` unchanged for historical staff reads.
   - pgTAP: `supabase/tests/variant_lifecycle.test.sql` (positive control, cross-store refusal,
     `ST219..ST222`, default switch price sync, RLS).
2. **`_product_images_variant_id.sql`:**
   - Add `product_images.variant_id uuid` + composite FK
     `(store_id, variant_id) REFERENCES public.product_variants(store_id, id) ON DELETE SET NULL (variant_id)`
     (column-list form keeps `store_id NOT NULL`).
   - Index `(product_id, variant_id, sort_order)`.
   - Trigger enforcing `image.product_id = variant.product_id` (`ST223`).
   - Existing `product_images` RLS applies unchanged.
   - pgTAP: `supabase/tests/product_images_variant_id.test.sql`.

## API, OpenAPI & UI

- `db-error.ts`: map `ST219..ST223` to `409`.
- OpenAPI + Orval codegen + route permissions (`stock.ts`, `catalog.ts`, all `products.manage`):
  - `POST /admin/variants/:id/set-default` → `set_default_variant` RPC + audit.
  - `POST /admin/variants/:id/archive` & `/restore` → update `archived_at` + audit.
  - `PATCH /admin/products/:id/images/:imageId` → assign/clear `variant_id`.
- `PATCH /admin/variants/:id`: delegate `is_default: true` to RPC; reject `is_default: false`.
- `GET /admin/products/:id/variants`: include `archived_at` (admin sees archived rows for restore).
- `GET/POST /admin/products/:id/images` & upload: return/accept optional `variant_id`.
- `POST /products/prices` & `order-quote.ts`: skip/reject `archived_at !== null` (`409 variant_archived`).
- Admin UI (`az`/`en`/`ru` + audit labels):
  - `ProductVariantManager.tsx`: "Əsas et", "Arxivləşdir" / "Bərpa et" with confirm dialog; muted archived list.
  - `ProductImagePanel.tsx` / `ImageGrid.tsx`: variant dropdown per image and on upload/paste.
- Storefront (`storefront-reads.ts`, `variants.ts`, `ProductDetail.tsx`, `ProductGallery.tsx`):
  - Select `archived_at` and `variant_id`; drop archived variants in `extractStorefrontVariants`.
  - Filter gallery by selected variant (see decision 3 below).

## Decisions Needed Before Coding

1. **Archive when `on_hand > 0`:** *(A, rec.)* allow with warning (block only `is_default` + active
   reservations); *(B)* block until `on_hand = 0`.
2. **`MAX_IMAGES_PER_PRODUCT`:** *(A, rec.)* raise `5 → 20`; *(B)* keep `5`.
3. **Storefront image rule:** *(A, rec.)* variant images first + shared (`null`) images after, fallback
   to all if none; *(B)* strictly only variant images when present.
4. **Phase 3 DB hygiene** (case-insensitive option unique indexes, `cart_items` partial unique index):
   *(A, rec.)* separate PR/migration; *(B)* bundle into Phase 4.

## Verification

`pnpm db:rebuild --skip-api` (commit `schema.snapshot.txt`), pgTAP (`supabase test db`), Orval
codegen, targeted API/Store unit tests, `pnpm run audit:invariants`, `pnpm run typecheck`,
`pnpm run docs:index` / `docs:size`.
