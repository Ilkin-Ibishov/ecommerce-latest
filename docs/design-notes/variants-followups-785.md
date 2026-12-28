# Design note: product-variant follow-ups (#785)

The seven unchecked items of #785, done in one feature branch `feat/variants-followups-785`. Five builders work in
parallel, split by files (§ Ownership); the orchestrator merges, regenerates `supabase/schema.snapshot.txt` once and
runs pgTAP on the local stack.

## 1. US-1 rename an option type or value
- `PATCH /admin/options/:optionTypeId` `{ name }` and `PATCH /admin/option-values/:valueId` `{ value }`, in the
  spec first, then codegen. Same checks as create: trimmed, not blank, unique by `foldOptionLabel` within the product
  (type) or the type (value): 409 `option_type_exists` / `option_value_exists`, also on a 23505 race. Audit
  `rename_product_option` / `rename_product_option_value` with old and new label.
- Past orders keep their snapshot; nothing else stores the label, so one `UPDATE` is the whole write.
- New file `routes/inventory-options-rename.ts` (the options file is at 151 lines). Admin UI: rename in
  `ProductOptionsPanel`.

## 2. US-5 delete a variant with no history
- `DELETE /admin/variants/:id` calls one RPC `admin_delete_variant(p_variant_id, p_actor_id)` that locks the row and
  refuses with a coded error when the variant is the default (`variant_is_default`) or has history
  (`variant_has_history`). History = any `order_items` row (its FK is `ON DELETE SET NULL`, so the database would
  not stop it) or any row in a table whose FK is `ON DELETE RESTRICT` (stock movements, counter sales, reservations,
  bundle lines and parts, receipts, stocktake lines, returns, assembly). The RPC checks `order_items` explicitly and
  maps a `foreign_key_violation` from the delete to `variant_has_history`, so a new RESTRICT table is covered
  without editing the function. Rows that cascade (option values, barcodes, costs, cart lines) go with it.
- The route answers 409 with the code; the UI shows a delete button next to archive, with a confirm, and the refusal
  as a translated message ("archive it instead").

## 3. US-4 "from X AZN" on product cards
- Cards read availability through `selectAvailabilityForProducts`; a sibling query reads active variant prices
  (`product_variants` `product_id, price` where `archived_at is null`, readable by the storefront already) and the
  summary gains `minPrice`/`maxPrice`. A card whose active variants have different prices shows the minimum as
  "From {amount} AZN" (new key, three locales); the rest render as today. No migration.

## 4. Option label on phone/manual orders and order edits
- The label builder in `order-quote.ts` moves to `lib/variant-title.ts` and both `order-quote.ts` and
  `order-lines-price.ts` call it; `priceLines` selects the same `variant_option_values(...)` embed. A variant
  without options keeps the product title, as online does.

## 5. Archived variant in a guest cart or reorder
- Checkout's price refresh removes lines the server no longer prices but says nothing. It now counts what it removed
  and shows the existing `Checkout.productNoLongerSold` message. Reorder (`OrderCard`) counts the lines it skipped
  and shows the existing `Toast.cartItemsRemoved` toast. The price refresh moves into a hook (`CheckoutPage.tsx` is
  660 lines; it must not grow).

## 6. Option combination uniqueness in the database
- `product_variants.option_signature text`: the variant's option value ids, sorted and joined; null when it has none.
  A trigger on `variant_option_values` (insert, update, delete) keeps it current.
- `EXCLUDE USING btree (product_id WITH =, option_signature WITH =) WHERE (option_signature IS NOT NULL)
  DEFERRABLE INITIALLY DEFERRED`. Deferred, because `admin_update_variant` inserts the new values before it deletes
  the old ones and `admin_create_product_with_variants` inserts values row by row: only the committed state counts.
  Archived variants count, as the app check (`checkVariantOptionRules`) already does, so restoring one cannot
  create a duplicate.
- Backfill the column in the migration. If existing data has a duplicate the migration fails loudly; we checked the
  test project before the final PR (§ Risks).
- The API maps `exclusion_violation` (23P01) to 409 `variant_option_combo_exists`.

## 7. Cart merge all-or-nothing
- `POST /cart/merge` calls one RPC `merge_guest_cart(p_session_id, p_user_id)`: sums guest lines into the user's
  lines (capped at 99, as `lib/cart-merge.ts`), inserts the new ones and deletes the guest rows, in one transaction.
  A retry after any failure finds the guest rows still there and the user's rows unchanged, so nothing doubles; a
  retry after success finds no guest rows.
- Test that fails without the fix: the route test feeds a database fake whose second write fails, then retries, and
  asserts the user's quantities equal one merge. pgTAP checks the RPC: sum, cap, guest rows gone, second call no-op.

## Ownership (no file in two groups)
| Group | Model | Items | Files |
|---|---|---|---|
| A | Sonnet | 1, 2 | `openapi.yaml` + codegen output, `routes/inventory-options-rename.ts`, `routes/inventory-variant-delete.ts`, route mounting and `lib/route-permissions/*`, migration `20261228120000_admin_delete_variant.sql`, its pgTAP, `components/admin/product-variants/*`, admin i18n |
| B | Sonnet | 3 | `lib/storefront/option-choice.ts`, `lib/queries/storefront-reads.ts`, `ProductCard`, `ProductGrid`, home shelf, products, search and wishlist pages, store-browse i18n |
| C | Haiku | 4 | `services/order-quote.ts`, `services/order-lines-price.ts`, new `lib/variant-title.ts`, their unit tests |
| D | Sonnet | 5, 7 | `routes/cart.ts`, migration `20261228120100_merge_guest_cart.sql`, its pgTAP, `CheckoutPage.tsx` + new hook, `profile/OrderCard.tsx` |
| E | Sonnet | 6 | migration `20261228120200_variant_option_signature.sql`, its pgTAP, `lib/db-error.ts` (23P01 mapping) |

## Risks
- Existing duplicate combinations block migration 6. Checked on the test project before the final PR.
- `supabase/schema.snapshot.txt` is regenerated once by the orchestrator after the three migrations merge.
- Concurrent default-switch deadlock (money review of #788) stays out of scope.
