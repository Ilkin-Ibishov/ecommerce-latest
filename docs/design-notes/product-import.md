# Design note: product import from CSV/Excel (#257)

Status: approved by delegation (Ilkin 2026-12-07 "decide and continue"; CTO delegation 2026-12-08).

## 1. Problem
A new seller types 200-500 SKUs by hand. We have no product import and no product export (only an orders CSV), so there is no "existing export format" to match; the template defined here becomes that format.

## 2. Design
- **Parsing happens in the browser.** The admin page reads CSV (`,` or `;`, UTF-8 BOM) with a small own parser and `.xlsx` with a lazily loaded reader, maps headers to canonical fields (with Shopify aliases such as `Handle`, `Title`, `Variant SKU`, `Variant Price`), and sends plain JSON. The API therefore takes no file upload and adds no parser dependency to the server (smaller attack surface, `minimumReleaseAge` untouched, easy to unit test).
- `POST /api/admin/products/import`, `requireAdmin`, body `{ dry_run: boolean, rows: Row[] }`, max 500 rows and the existing JSON limit, rate limited. Response `{ summary: {create, update, unchanged, error}, rows: [{ row, sku, action, errors[] }] }`.
- Canonical fields: `sku` (required, the match key), `name`, `price`, `compare_at_price`, `cost`, `stock`, `track_stock`, `category` (name, `>` or `|` separates several), `brand`, `description`, `status`, `image_urls`. Optional `name_ru`, `name_en`, `description_ru`, `description_en`.
- **Idempotent by SKU.** A row matches a variant of this store by SKU. Match: update; no match: create. Re-importing the same file changes nothing. Never deletes. Duplicate SKUs inside one file are an error on the later rows.
- **Create** goes through the existing `admin_save_product` RPC (opening balance is written to the ledger by the RPC). **Update** reads the current product, merges the changed fields and calls the same RPC (it overwrites slug/brand when absent from the payload, so the merge is required).
- **Stock on update** = target minus `on_hand`, written as one `stock_movements` row with reason `manual_adjustment` through the same insert the `/admin/stock/adjust` route uses; delta 0 writes nothing. No direct `on_hand`/`variant_costs` writes; `cost` goes through the RPC like the product form does.
- **Categories** are matched by translated title in this store, created (slug from the title) when missing. All of it uses `storeDb(req)`/`req.admin`, so RLS and store scope apply.
- **Dry run** runs the same validation plus the SKU/slug lookups and returns the plan without writing.
- Per-row independence: a bad row does not stop the others. Not one big transaction, because 500 rows in one RPC would hide the per-row report and hold locks; the cost is a partially imported file, which is safe because of idempotency.
- Plan quota (`enforceQuota("products")`) is checked once for the number of rows that would be created.

## 3. Slices
1. API: validation/normalisation service, dry run, simple products, categories, stock, OpenAPI entry, unit tests.
2. API: option/variant rows grouped by `handle` (rows after the first with the same handle add variants).
3. Frontend (held for the batched Vercel deploy): admin page with file pick, column mapping, template download, preview with row errors, import, XLSX.

## 4. Trade-offs
- Client parsing means a very large file is limited by the browser; 500 rows per request, the UI sends several batches.
- XLSX is optional in slice 3; CSV covers Shopify and Excel "save as CSV".
- AI/photo import is out of scope (phase 2 of the issue).

## Blocked / Assumptions / Not verified
- Assumption: default title language is `az`. Overlap: #139 (zod validation) and #152 (inventory services) touch other files; this adds new files only.

## 5. Slice 2 as built (variants)
- Columns `handle`, `option1..3_name/value`. Rows with the same handle are one product; the **first row** carries the product fields and is its main (default) variant, later rows are extra variants matched by their own SKU (price, cost, stock only; options are not changed on update). A handle without options, and Shopify's `Default Title` option, mean a simple product.
- A group is all-or-nothing at plan time: if any row of a handle is invalid, every row of it is reported and none is written. Option names must match across rows and combinations must be unique.
- Variant writes live in `lib/inventory/product-import-variants.ts` so the `variant_costs` and ledger invariants stay allow-listed; opening stock is `opening_balance`, later changes `manual_adjustment`.
- Plan quota counts products, not variants. Row limit stays 200 per request.
