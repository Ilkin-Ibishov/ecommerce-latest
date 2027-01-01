// #538 (docs/design-notes/rbac-v1.md Appendix A): Inventory, variants, goods receipts, stocktakes, suppliers and gift boxes.
// "METHOD /path" → permission expression ("a|b" any of, "a+b" all of, "OWNER", "TEAM"). Re-exported by
// ../route-permissions.ts; one entry per route.
export const STOCK_ROUTES: Record<string, string> = {
  // admin/gift-box-batches.ts
  "POST /admin/gift-boxes/:id/batches": "stock.adjust",
  "POST /admin/assembly-batches/:id/confirm": "stock.manage",
  "POST /admin/assembly-batches/:id/damage": "stock.manage",
  "POST /admin/gift-boxes/:id/break": "stock.adjust",
  "POST /admin/assembly-batches/:id/close": "stock.adjust", // runtime-built path (§18.3)
  "POST /admin/assembly-batches/:id/cancel": "stock.adjust", // runtime-built path (§18.3)
  // admin/gift-boxes.ts
  "GET /admin/gift-boxes": "stock.view",
  "POST /admin/gift-boxes": "products.manage",
  "GET /admin/gift-boxes/:id": "stock.view",
  "PUT /admin/gift-boxes/:id": "products.manage",
  // admin/inventory-signals.ts
  "GET /admin/inventory/signals/summary": "stock.view",
  "GET /admin/inventory/signals/low-stock": "stock.view",
  "GET /admin/inventory/signals/dead-stock": "stock.view",
  "GET /admin/inventory/signals/reorder": "stock.adjust",
  "GET /admin/inventory/availability": "stock.view",
  // admin/receipt-lines.ts
  "POST /admin/receipts/:id/lines": "stock.manage",
  "PATCH /admin/receipts/:id/lines/:lineId": "stock.manage",
  "DELETE /admin/receipts/:id/lines/:lineId": "stock.manage",
  // admin/receipts-copy.ts
  "POST /admin/receipts/:id/copy": "stock.manage",
  // admin/receipts-detail.ts
  "GET /admin/receipts/:id": "stock.view",
  // admin/receipts-list.ts
  "GET /admin/receipts": "stock.view",
  "POST /admin/receipts": "stock.manage",
  // admin/receipts-post.ts
  "POST /admin/receipts/:id/post": "stock.manage",
  "POST /admin/receipts/:id/reverse": "stock.adjust",
  // admin/receipts-update.ts
  "PATCH /admin/receipts/:id": "stock.manage",
  "DELETE /admin/receipts/:id": "stock.manage",
  // admin/stocktake-lines.ts
  "POST /admin/stocktakes/:id/lines": "stock.manage",
  "PATCH /admin/stocktakes/:id/lines/:lineId": "stock.manage",
  "DELETE /admin/stocktakes/:id/lines/:lineId": "stock.manage",
  // admin/stocktakes-crud.ts
  "GET /admin/stocktakes": "stock.view",
  "POST /admin/stocktakes": "stock.manage",
  "GET /admin/stocktakes/:id": "stock.view",
  // admin/stocktakes-post.ts
  "POST /admin/stocktakes/:id/opening-costs": "stock.adjust+money.view",
  "POST /admin/stocktakes/:id/post": "stock.adjust",
  "GET /admin/stocktakes/:id/uncounted": "stock.adjust",
  // admin/stocktakes-resolve.ts
  "GET /admin/stocktakes/:id/variance": "stock.adjust",
  "POST /admin/stocktakes/:id/resolve": "stock.adjust",
  // admin/stocktakes-update.ts
  "PATCH /admin/stocktakes/:id": "stock.manage",
  "DELETE /admin/stocktakes/:id": "stock.adjust",
  // admin/suppliers.ts
  "GET /admin/suppliers": "stock.view",
  "GET /admin/suppliers/:id": "stock.view",
  "POST /admin/suppliers": "stock.manage",
  "PATCH /admin/suppliers/:id": "stock.manage",
  "DELETE /admin/suppliers/:id": "stock.adjust",
  // inventory-options.ts (#754)
  "POST /admin/products/:id/options": "products.manage",
  "POST /admin/options/:optionTypeId/values": "products.manage",
  "DELETE /admin/options/:optionTypeId": "products.manage",
  "DELETE /admin/option-values/:valueId": "products.manage",
  // inventory-options-rename.ts (#785)
  "PATCH /admin/options/:optionTypeId": "products.manage",
  "PATCH /admin/option-values/:valueId": "products.manage",
  // inventory-scan.ts
  "GET /inventory/scan/:barcode": "stock.view|counter.view",
  // inventory-stock-adjust.ts
  "POST /admin/stock/adjust": "stock.adjust",
  // inventory-variant-update.ts
  "PATCH /admin/variants/:id": "products.manage|stock.manage",
  // inventory-variant-lifecycle.ts (#754 Phase 4)
  "POST /admin/variants/:id/set-default": "products.manage",
  "POST /admin/variants/:id/archive": "products.manage",
  "POST /admin/variants/:id/restore": "products.manage",
  // inventory-variant-delete.ts (#785)
  "DELETE /admin/variants/:id": "products.manage",
  // inventory-variants.ts
  "GET /admin/variants/:id/movements": "stock.view",
  "GET /admin/products/:id/variants": "stock.view|products.view",
  // admin/product-purchases.ts (#939): the product page's "Alış" panel; costs only with money.view.
  "GET /admin/products/:id/purchases": "stock.view",
  "POST /admin/products/:id/variants": "products.manage|stock.manage",
};
