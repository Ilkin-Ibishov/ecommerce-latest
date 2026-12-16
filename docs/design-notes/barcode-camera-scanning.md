# Barcode Camera Scanning, Lookup, and In-Store Labels (#411)

Status: approved by owner in chat (2026-12-16) for immediate v1 implementation.

## 1. Decisions & Trade-offs

### 1.1 Per-store barcode uniqueness vs. Scenario S2
- **Decision (owner, 2026-12-16):** Enforce strict 1-to-1 uniqueness per store: `CREATE UNIQUE INDEX uq_variant_barcodes_store_barcode ON public.variant_barcodes (store_id, barcode);`.
- **Intersection with `docs/tasks/identification-scenario-matrix.md`:** Scenario S2 previously allowed one manufacturer barcode across several variants of the same product via `(variant_id, barcode)`. Under strict `(store_id, barcode)` uniqueness, each variant that needs barcode identification gets its own barcode (manufacturer or generated internal `20`–`29` EAN-13). We keep `uq_variant_barcodes_variant_barcode` alongside the new index so existing `onConflict: "variant_id,barcode"` upserts continue working, while duplicate barcodes across two variants in the same store raise SQLSTATE `23505` mapped to HTTP `409 Conflict` with a localized error message.
- **Migration safety:** Before creating `uq_variant_barcodes_store_barcode`, the migration removes any pre-existing duplicate `(store_id, barcode)` rows (keeping `is_primary DESC, created_at ASC, id ASC`), so it applies cleanly to both an empty database and a populated database.

### 1.2 Single source of truth: `variant_barcodes`
- All read paths (`inventory-scan.ts`, `counter-lookup.ts`, `inventory-variants.ts`, `stock-adjust.ts`, `gift-box-read.ts`, low-stock/reorder SQL functions) already read `variant_barcodes`.
- `admin_save_product` is updated (from latest `20261213210510_admin_save_product_cost_required.sql`) to accept optional `barcode` and `barcode_source` (`'manufacturer' | 'internal'`, default `'manufacturer'`) in `p_payload`:
  - On **create** (`p_product_id IS NULL`): if `barcode` is non-empty, inserts into `variant_barcodes` (`is_primary = true`, `pack_quantity = 1`) for `v_default_var_id` and mirrors to `product_variants.barcode` for legacy compatibility.
  - On **update** (`p_product_id IS NOT NULL`): only touches `variant_barcodes` when `p_payload ? 'barcode'` is present; when `NULL`/empty, removes the default variant's primary barcode; when non-empty, updates/replaces the primary barcode for `v_default_var_id`.

### 1.3 Lookup order and open product databases
- **Order:** (1) Shop's own catalog (`variant_barcodes` scoped to `req.storeId`) -> (2) Open Food Facts / Open Products Facts / Open Beauty Facts (`/api/v2/product/{code}.json`, queried with 3.5s timeout and `User-Agent: SatioAdmin/1.0`) -> (3) UPCitemdb trial API (existing `lookupBarcode` with daily 100-req limit).
- **Attribution & resilience:** Responses carry `source` (`openfoodfacts`, `openproductsfacts`, `openbeautyfacts`, `upcitemdb`) so the UI shows an attribution notice when prefilled (ODbL compliance). External failures, timeouts, invalid check digits, or 429s never block product creation (`status: "not_found"`, `external: null`).
- **Ordinary flow & S3/S12b intersection:** Scanning an existing shop barcode on the new-product screen opens that existing product instead of creating a duplicate. Scanning a new code prefills barcode, and (when matched externally) fills empty `title`, `brand`, `slug`, and candidate `images` — while still requiring owner-entered `price`, `cost_price` (S3), and `category_ids` (S12b) before saving.

### 1.4 Camera scanning library (iOS Safari + Android Chrome + CSP)
- **Constraint:** `cloudflare/worker.ts` and `artifacts/store/public/_headers` set `Permissions-Policy: camera=(self)` (camera allowed) and a strict CSP without `'wasm-unsafe-eval'` (WASM polyfills like `zxing-wasm` would fail CSP without modifying security headers).
- **Design:** Prefer native `window.BarcodeDetector` where supported (Chrome for Android, Edge, macOS Chrome) and dynamically `import("@zxing/browser")` (`@zxing/library`, Apache-2.0, pure JS/TS) only when `BarcodeDetector` is unavailable (iOS Safari, Firefox).
- **Trade-off vs. `html5-qrcode`:** `@zxing/browser` is actively modular, pure JS, lazy-loaded only on fallback browsers (0 KB initial bundle impact), and lets us use our own accessible native `<dialog>` UI with torch toggle (`track.applyConstraints({ advanced: [{ torch }] })`), `<video playsInline muted>` (required by iOS Safari), Web Audio API beep, and `navigator.vibrate`.
- **Supported formats:** EAN-13, EAN-8, UPC-A, UPC-E, Code 128, QR Code.

### 1.5 In-store EAN-13 (prefixes `20`–`29`) and thermal labels
- **Generation:** Server endpoint `POST /api/admin/barcodes/generate` generates a valid 13-digit EAN-13 starting with prefix `20` (in GS1 `20`–`29` in-store range) + 10 random digits + GS1 modulo-10 check digit, checking `variant_barcodes` in the current store for uniqueness (retrying up to 10 times; or `POST /api/admin/variants/:id/barcode/generate` to generate and immediately assign as `source = 'internal'`).
- **Label printing:** Pure TypeScript SVG barcode encoder (EAN-13 / EAN-8 / UPC-A + Code 128 fallback for non-EAN codes) + `BarcodeLabelPrintDialog` supporting both **40 × 30 mm** and **58 × 40 mm** thermal presets via `@media print` `@page` rules, single-variant print (from product edit & variant manager) and batch print (from products list bulk bar).

### 1.6 Counter / till scanning
- **Ordinary flow:** `LookupBox` keeps handheld USB/Bluetooth scanner keyboard focus as today. A **Scan** camera button opens `BarcodeScannerDialog` (`LookupBox` temporarily pauses focus-stealing while the dialog is open).
- **Unknown barcode:** When `GET /admin/counter/lookup` returns `items: []`, `LookupBox` shows the missed code and, if `isAdmin` (owner/admin only, matching `docs/decisions.md` that sellers do not create/edit products in v1), displays a **Create product with this barcode** link to `/admin/products/new?barcode=<code>`.
