# CAT-015: Stock field on the product edit form is editable but silently ignored on save

Status: fixed
Severity: medium
Type: ux
Area: Admin > Products > Edit product
Files: artifacts/store/src/pages/admin/ProductFormPage.tsx:70, artifacts/store/src/pages/admin/ProductFormPage.tsx:124, artifacts/store/src/pages/admin/ProductFormPage.tsx:183, artifacts/api-server/src/routes/admin/products.ts:151

## Problem
The edit form shows a "Stock" number input pre-filled from `products.stock`, a stale legacy column (see CAT-003). It sends the value on save. The PATCH handler deliberately never writes stock, and the response gives no hint of that. The owner types a new stock number, saves, gets redirected to the list, and the change is gone.

## Evidence
- `ProductFormPage.tsx:70`: `setStock(data.stock)`. `:183`: `<N label={t("Admin.ProductForm.labelStock")} value={stock} onChange={setStock} integer />` is rendered in both create and edit mode.
- `ProductFormPage.tsx:124`: `stock` is in the body.
- `products.ts:147` destructures `stock`. `:151`: `// Note: stock is NEVER updated directly on edit`. `stock` is unused.

## Impact
The owner believes they corrected stock, while the storefront and till keep selling from the old quantity.

## Fix
In edit mode, render stock read-only as the sum of variant `on_hand`, with a link or hint to the variant manager or the quick stock edit (which writes a ledger movement with a reason). Keep the input only in create mode, where it becomes the opening balance, and label it "Opening stock".

## Acceptance
- In edit mode there is no editable stock input, and the displayed number equals the variants' total on-hand.
- In create mode the field is labelled as opening stock, and the created product shows that quantity in the list.

## Resolution
- `ProductFormPage.tsx`: selected `product_variants(on_hand)` when loading an existing product and summed `on_hand` across variants; in edit mode rendered a read-only stock display (`data-testid="product-stock-readonly"`) with a link to `/admin/inventory` and omitted `stock` from the `PATCH` payload; in create mode labelled the stock input as Opening stock.
