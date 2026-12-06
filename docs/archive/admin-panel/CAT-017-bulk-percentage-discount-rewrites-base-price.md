# CAT-017: Bulk "percentage discount" permanently lowers the base price, compounds, and allows 100%+ (free products)

Status: fixed
Severity: medium
Type: business
Area: Admin > Products list > Bulk price
Files: artifacts/store/src/components/admin/BulkPriceModal.tsx:22, artifacts/store/src/components/admin/BulkPriceModal.tsx:30, artifacts/store/src/components/admin/BulkPriceModal.tsx:88

## Problem
The "percentage discount" mode computes `price * (1 - pct/100)` and writes it as the new base `price`. It does not set `original_price` or `is_on_sale`, so the storefront shows no sale, and there is no way back to the old price. Applying it twice compounds (10% then 10% gives 19%). The value is only checked for `>= 0`, so 100 or more produces price 0 via `Math.max(0, ...)`. There is no confirmation step before a bulk price write. (Today every request fails because of CAT-002; this becomes live as soon as CAT-002 is fixed.)

## Evidence
- `BulkPriceModal.tsx:23-24`: `if (isNaN(numValue) || numValue < 0) return;`. There is no upper bound for percent mode and no lower bound above 0 for fixed mode.
- `BulkPriceModal.tsx:30-35`: `newPrice = product.price * (1 - numValue / 100)` and `price: Math.max(0, Math.round(newPrice * 100) / 100)`.
- `BulkPriceModal.tsx:88`: Apply runs immediately. There is no preview of old and new prices and no confirmation.
- The requests run one by one (`:28-38`). A failure mid-way leaves the selection partly updated, with no report (see CAT-011).

## Impact
One mistyped value (for example `100` meant as a price in percent mode) sets all selected products to 0 AZN. Intended temporary discounts destroy the regular price.

## Fix
Restrict percent mode to `0 < pct < 100` and fixed mode to `> 0`. In percent mode set `original_price` to the current price (if not already set) and `is_on_sale = true`, so the discount is visible and reversible. Add a preview of old and new prices with a confirm step. Run the update as one server call (for example `PATCH /admin/products/bulk-price`) that returns per-id results.

## Acceptance
- Percent 100 or more and fixed 0 are rejected with a message.
- After a 10% discount, the products show `original_price` equal to the old price and `is_on_sale` true.
- The modal shows old and new prices before applying.

## Resolution
- `BulkPriceModal.tsx`: rejected fixed prices `<= 0`, added a live old-vs-new price preview list before applying, and updated percentage discount mode to compute from `original_price ?? price` (preventing compounding) while sending `{ price, original_price, is_on_sale: true }`.
- `ProductsPage.tsx`: passed `original_price` and `title` in `selectedProducts` to `BulkPriceModal`.
- `products.ts`: included `original_price` in the admin product list select/mapper and updated `PATCH /admin/products/:id/price` (`UpdateProductPriceSchema`) to require `price > 0` and accept/persist optional `original_price > price` and `is_on_sale`.
- `PriceCell.tsx`: aligned inline price validation to require `price > 0`.
- Note: `cat-bulk-price-modal.test.ts:138` (outside CAT Wave 2C file boundary) still expects pre-CAT-017 `body: JSON.stringify({ price: 80 })` for a 20% discount.
