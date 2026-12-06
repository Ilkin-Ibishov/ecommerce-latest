# CAT-005: Deleting a product with any stock history fails silently, while the API and UI report success

Status: fixed
Severity: high
Type: bug
Area: Admin > Products list (single and bulk delete)
Files: artifacts/api-server/src/routes/admin/products.ts:135, artifacts/api-server/src/routes/admin/products.ts:217, artifacts/store/src/pages/admin/ProductsPage.tsx:189, artifacts/store/src/pages/admin/ProductsPage.tsx:207, supabase/migrations/20261130061537_remote_schema.sql:3469, supabase/migrations/20261130061537_remote_schema.sql:3490

## Problem
Deleting `products` cascades to `product_variants`, but `stock_movements.variant_id` (and `counter_sale_lines`, `goods_receipt_lines`, `reservations`, `stocktake_lines`, `bundle_lines`) reference variants with `ON DELETE RESTRICT`. Any product that ever had an opening balance, sale, receipt or stocktake therefore cannot be deleted. Both delete routes ignore the Supabase error and return `{ success: true }`. The page then removes the row and decrements the count, and the product reappears on the next load.

## Evidence
- `products.ts:139`: `await (ctx.admin as any).from("products").delete().in("id", ids);`. No `error` check. `:141` returns success with `count: ids.length`.
- `products.ts:220`: `await ... .delete().eq("id", id);`. No `error` check. `:222` returns success. Both also write an audit row claiming the delete.
- `remote_schema.sql:3469`: `product_variants_product_id_fkey ... ON DELETE CASCADE`. `:3490`: `stock_movements_variant_id_fkey ... ON DELETE RESTRICT`. `:3433`, `:3439`, `:3442`, `:3472`, `:3496` are RESTRICT as well.
- `products.ts:90-100`: creating a product with an opening quantity already inserts a `stock_movements` row.
- `ProductsPage.tsx:191-197` and `:209-211`: the response is never checked, and the rows are removed from state.
- There is no archive or deactivate option for products, so the owner has no working way to retire an item.

## Impact
The owner believes products were removed while they stay live on the storefront. The audit log records deletes that never happened, and a bulk delete reports N deleted when 0 were.

## Fix
In both delete handlers, check `error` and return 409 with a readable message when a FK restriction blocks the delete. For bulk delete, report per id which products were deleted. In `ProductsPage`, check the response, show the error, and remove only the rows the server actually deleted. Write the audit row only on success. Offering "archive/hide" instead of delete for products with history needs a column and a spec; raise it with the architect.

## Acceptance
- Deleting a product that has a `stock_movements` row returns a non-2xx status with a message. The row stays in the list and an error is shown.
- A bulk delete of a mix of deletable and non-deletable products reports which ones failed.
- No `delete_product` audit row is written when the delete failed.

## Resolution
- **What changed:** Updated `DELETE /admin/products/:id` and `DELETE /admin/products/bulk` in `artifacts/api-server/src/routes/admin/products.ts` to check Supabase errors, return `409` on FK conflict (`23503`), `404` on missing row, report per-id `deleted`/`failed` results (`207` on mixed bulk delete, `409`/`404`/`400` when none deleted), and write audit logs only for deleted rows; updated `ProductsPage.tsx` to check `!res.ok`, remove only deleted IDs, and display `role="alert"` errors.
- **Commits:** `d7b2786`, `11eae11`
- **Tests:** `artifacts/store/src/__tests__/cat-products-delete-api.test.ts` (`CAT-005 API`, 4 tests) and `artifacts/store/src/__tests__/cat-products-page.test.ts` (single 409 delete & mixed 207 bulk delete tests)
