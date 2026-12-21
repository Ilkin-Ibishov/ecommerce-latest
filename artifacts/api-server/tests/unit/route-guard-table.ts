// The pre-F2 role guard table (S2), frozen as it was at the base of #538 (commit c708e88, from the router walk of
// tests/admin-route-guards.test.ts at that time). One row per guarded route, as "METHOD path" (an array path is
// written joined by ","). "owner": owner only. "seller": owner and sellers (today's staff).
// Do not edit it: tests/unit/rbac-seller-parity.test.ts (T2) checks that a Seller gets the same answer as a staff
// member got here on every route. New routes go into ROUTE_PERMISSIONS only (src/lib/route-permissions.ts).
export const ROUTE_GUARDS: Record<string, "owner" | "seller"> = {
  // admin/banners.ts
  "GET /admin/banners": "owner",
  "POST /admin/banners": "owner",
  "DELETE /admin/banners/:id": "owner",
  "PATCH /admin/banners/:id": "owner",
  // admin/barcodes.ts (#411)
  "GET /admin/barcodes/lookup": "owner",
  "POST /admin/barcodes/generate": "owner",
  "POST /admin/variants/:id/barcode/generate": "owner",
  "POST /admin/barcodes/labels": "owner",
  // admin/brands-management.ts
  "GET /admin/brands": "owner",
  "POST /admin/brands": "owner",
  "DELETE /admin/brands/:id": "owner",
  "PATCH /admin/brands/:id": "owner",
  "PATCH /admin/brands/reorder": "owner",
  // admin/bundles.ts
  "GET /admin/bundles": "owner",
  "POST /admin/bundles": "owner",
  "DELETE /admin/bundles/:id": "owner",
  "PUT /admin/bundles/:id": "owner",
  "GET /admin/gift-boxes": "seller",
  "POST /admin/gift-boxes": "owner",
  "GET /admin/gift-boxes/:id": "seller",
  "PUT /admin/gift-boxes/:id": "owner",
  "POST /admin/gift-boxes/:id/batches": "owner",
  "POST /admin/gift-boxes/:id/break": "owner",
  // admin/returns.ts (S11)
  "GET /admin/returns/source": "seller",
  "POST /admin/returns/preview": "seller",
  "POST /admin/returns": "seller",
  "GET /admin/returns": "seller",
  "GET /admin/returns/:id": "seller",
  "POST /admin/returns/:id/exchange": "seller",
  "POST /admin/returns/:id/approve": "owner",
  "POST /admin/returns/:id/reject": "owner",
  "POST /admin/assembly-batches/:id/confirm": "seller",
  "POST /admin/assembly-batches/:id/damage": "seller",
  "POST /admin/assembly-batches/:id/close": "owner",
  "POST /admin/assembly-batches/:id/cancel": "owner",
  // admin/categories.ts
  "POST /admin/categories": "seller",
  "PUT /admin/categories/reorder": "seller",
  "DELETE /admin/categories/:id": "owner",
  "PATCH /admin/categories/:id": "seller",
  // admin/comments.ts
  "GET /admin/comments": "seller",
  "DELETE /admin/comments/:id": "owner",
  "PATCH /admin/comments/:id": "seller",
  // admin/counter-lookup.ts
  "GET /admin/counter/bundles": "seller",
  "GET /admin/counter/lookup": "seller",
  // admin/counter-sales.ts
  "GET /admin/counter/flagged": "owner",
  "GET /admin/counter/sales": "seller",
  "POST /admin/counter/sales": "seller",
  "GET /admin/counter/sales/:id": "seller",
  "POST /admin/counter/sales/:id/post-pending": "owner",
  "POST /admin/counter/sales/:id/void": "owner",
  "POST /admin/counter/sales/:id/withdraw": "seller",
  // admin/counter-customers.ts (S6)
  "GET /admin/counter/customers": "seller",
  "POST /admin/counter/customers": "seller",
  "GET /admin/counter/customers/:id": "seller",
  "PATCH /admin/counter/customers/:id/limit": "owner",
  "POST /admin/counter/customers/:id/repayments": "seller",
  "POST /admin/counter/customers/:id/write-offs": "owner",
  "POST /admin/counter/debt-entries/:id/reverse": "owner",
  "GET /admin/counter/debts": "seller",
  // admin/counter-settings.ts (S6)
  "GET /admin/counter/settings": "seller",
  "PUT /admin/counter/settings": "owner",
  // admin/cash-box.ts, cash-movements.ts, courier-handovers.ts (S7)
  "GET /admin/cash/box": "seller",
  "GET /admin/cash/people": "seller",
  "POST /admin/cash/start": "owner",
  "POST /admin/cash/counts": "seller",
  "GET /admin/cash/closes": "owner",
  "POST /admin/cash/closes": "seller",
  "POST /admin/cash/closes/:id/approve": "owner",
  "GET /admin/cash/movements": "owner",
  "POST /admin/cash/movements": "seller",
  "POST /admin/cash/movements/:id/reverse": "owner",
  "GET /admin/couriers/cash": "seller",
  "GET /admin/couriers/:id/orders-to-settle": "seller",
  "POST /admin/couriers/:id/debt-write-offs": "owner",
  "GET /admin/courier-handovers": "owner",
  "POST /admin/courier-handovers": "seller",
  "POST /admin/courier-handovers/:id/confirm": "owner",
  "POST /admin/courier-handovers/:id/reopen": "owner",
  // admin/money.ts, bank.ts (S8)
  "GET /admin/money/summary": "owner",
  "GET /admin/money/activity": "owner",
  "POST /admin/expenses": "seller",
  "POST /admin/expenses/:id/reverse": "owner",
  "GET /admin/bank": "owner",
  "POST /admin/bank/start": "owner",
  "PUT /admin/bank/settings": "owner",
  "POST /admin/bank/payouts": "owner",
  "POST /admin/bank/payouts/:id/reverse": "owner",
  "POST /admin/bank/movements": "owner",
  "POST /admin/bank/movements/:id/reverse": "owner",
  "POST /admin/bank/checks": "owner",
  // admin/coupons.ts
  "GET /admin/coupons": "owner",
  "POST /admin/coupons": "owner",
  "DELETE /admin/coupons/:id": "owner",
  "PATCH /admin/coupons/:id": "owner",
  // admin/courier-units.ts (S4)
  "GET /admin/courier-units": "seller",
  "POST /admin/orders/:id/courier-units/not-returned": "owner",
  "POST /admin/orders/:id/courier-units/receive": "seller",
  "POST /admin/orders/:id/courier-units/waive": "owner",
  // admin/delivery-methods.ts and admin/order-courier.ts (S10)
  "GET /admin/delivery-methods": "seller",
  "POST /admin/delivery-methods": "owner",
  "POST /admin/delivery-methods/preset": "owner",
  "PATCH /admin/delivery-methods/:id": "owner",
  "DELETE /admin/delivery-methods/:id": "owner",
  "GET /admin/couriers": "seller",
  "POST /admin/orders/:id/courier": "seller",
  // admin/delivery-steps.ts (#493)
  "GET /admin/preparing-step": "seller",
  // admin/order-carrier.ts (#494)
  "GET /admin/self-delivery": "seller",
  "POST /admin/orders/:id/carrier": "seller",
  "POST /admin/orders/:id/self-delivered": "seller",
  // admin/order-handoff.ts (#495)
  "POST /admin/orders/:id/handoff": "seller",
  // admin/order-attempts.ts (#496)
  "GET /admin/orders/:id/attempts": "seller",
  "POST /admin/orders/:id/attempts": "seller",
  "POST /admin/orders/:id/redeliver": "seller",
  "POST /admin/orders/:id/failed-cancel": "owner",
  // admin/courier-reassign.ts (#498)
  "GET /admin/couriers/:id/orders": "seller",
  "POST /admin/couriers/:id/reassign": "seller",
  // admin/dashboard.ts
  "GET /admin/dashboard/summary": "owner",
  // admin/inbox.ts
  "GET /admin/inbox": "seller",
  "GET /admin/inbox/count": "seller",
  "POST /admin/inbox/seen": "seller",
  // admin/inventory-signals.ts
  "GET /admin/inventory/availability": "seller",
  "GET /admin/inventory/signals/dead-stock": "seller",
  "GET /admin/inventory/signals/low-stock": "seller",
  "GET /admin/inventory/signals/reorder": "owner",
  "GET /admin/inventory/signals/summary": "seller",
  // admin/margins.ts
  "GET /admin/reports/margins,/admin/margins": "owner",
  // admin/loss-report.ts
  "GET /admin/reports/losses": "owner",
  // admin/manual-orders.ts, order-edit.ts, order-calls-transfers.ts (S9)
  "POST /admin/orders/manual": "seller",
  "POST /admin/location-link": "seller",
  "PATCH /admin/orders/:id": "seller",
  "PATCH /admin/orders/:id/address": "seller",
  "POST /admin/orders/:id/calls": "seller",
  "POST /admin/orders/:id/transfers": "seller",
  "POST /admin/orders/:id/transfers/:transferId/void": "owner",
  // admin/orders.ts
  "GET /admin/orders/aged-holds": "seller",
  "PATCH /admin/orders/:id/notes": "owner",
  "GET /admin/orders/:id/notifications": "owner",
  "PATCH /admin/orders/:id/status": "seller",
  "GET /admin/orders/export": "owner",
  // admin/products-bulk.ts
  "DELETE /admin/products/bulk": "owner",
  "PATCH /admin/products/bulk-flag": "owner",
  // admin/products-create.ts
  "POST /admin/products": "owner",
  // admin/products-duplicate.ts
  "POST /admin/products/:id/duplicate": "owner",
  // admin/products-import.ts
  "POST /admin/products/import": "owner",
  // admin/products-list.ts
  "GET /admin/products": "owner",
  // admin/products-pricing.ts
  "PATCH /admin/products/:id/price": "owner",
  "PATCH /admin/products/:id/stock": "owner",
  // admin/products-upload.ts
  "POST /admin/upload": "owner",
  // admin/products-write.ts
  "DELETE /admin/products/:id": "owner",
  "PATCH /admin/products/:id": "owner",
  // admin/receipt-lines.ts
  "POST /admin/receipts/:id/lines": "seller",
  "DELETE /admin/receipts/:id/lines/:lineId": "seller",
  "PATCH /admin/receipts/:id/lines/:lineId": "seller",
  // admin/receipts-detail.ts
  "GET /admin/receipts/:id": "seller",
  // admin/receipts-list.ts
  "GET /admin/receipts": "seller",
  "POST /admin/receipts": "seller",
  // admin/receipts-post.ts
  "POST /admin/receipts/:id/post": "seller",
  "POST /admin/receipts/:id/reverse": "owner",
  // admin/receipts-update.ts
  "DELETE /admin/receipts/:id": "seller",
  "PATCH /admin/receipts/:id": "seller",
  // admin/reservations-aged-create.ts
  "POST /admin/reservations": "seller",
  "GET /admin/reservations/aged": "owner",
  // admin/reservations-list.ts
  "GET /admin/reservations": "seller",
  // admin/reservations-payment-fulfil.ts
  "POST /admin/reservations/:id/fulfil": "seller",
  "POST /admin/reservations/:id/payment": "seller",
  // admin/reservations-release-price.ts
  "PATCH /admin/reservations/:id/price": "owner",
  "POST /admin/reservations/:id/release": "owner",
  // admin/settings.ts
  "GET /admin/settings": "owner",
  "PATCH /admin/settings": "owner",
  // admin/stocktake-lines.ts
  "POST /admin/stocktakes/:id/lines": "seller",
  "DELETE /admin/stocktakes/:id/lines/:lineId": "seller",
  "PATCH /admin/stocktakes/:id/lines/:lineId": "seller",
  // admin/stocktakes-crud.ts
  "GET /admin/stocktakes": "seller",
  "POST /admin/stocktakes": "seller",
  "GET /admin/stocktakes/:id": "seller",
  // admin/stocktakes-post.ts
  "POST /admin/stocktakes/:id/opening-costs": "owner",
  "POST /admin/stocktakes/:id/post": "owner",
  "GET /admin/stocktakes/:id/uncounted": "owner",
  // admin/stocktakes-resolve.ts
  "POST /admin/stocktakes/:id/resolve": "owner",
  "GET /admin/stocktakes/:id/variance": "owner",
  // admin/stocktakes-update.ts
  "DELETE /admin/stocktakes/:id": "owner",
  "PATCH /admin/stocktakes/:id": "seller",
  // admin/suppliers.ts
  "GET /admin/suppliers": "seller",
  "POST /admin/suppliers": "seller",
  "DELETE /admin/suppliers/:id": "owner",
  "GET /admin/suppliers/:id": "seller",
  "PATCH /admin/suppliers/:id": "seller",
  // admin/domain.ts (S15: own domain, Pro plan)
  "GET /admin/domain": "owner",
  "POST /admin/domain": "owner",
  "DELETE /admin/domain": "owner",
  "POST /admin/domain/check": "owner",
  // admin/onboarding.ts (S15)
  "GET /admin/onboarding": "owner",
  // admin/plan.ts (S15: plan choice and manual billing)
  "GET /admin/plan": "owner",
  "POST /admin/plan/choose": "owner",
  "POST /admin/plan/invoices/:id/paid": "owner",
  // admin/trial.ts
  "GET /admin/trial": "owner",
  // admin/usage.ts
  "GET /admin/usage": "owner",
  // admin/users.ts
  "GET /admin/users": "owner",
  "POST /admin/users": "owner",
  "PATCH /admin/users/:id/role": "owner",
  // admin/user-passwords.ts
  "POST /admin/users/:id/reset-password": "owner",
  "POST /admin/users/:id/resend-invite": "owner",
  // admin/whatsapp-settings.ts
  "DELETE /admin/settings/whatsapp": "owner",
  "GET /admin/settings/whatsapp": "owner",
  "PUT /admin/settings/whatsapp": "owner",
  "POST /admin/settings/whatsapp/test": "owner",
  // admin/whatsapp.ts
  "POST /admin/notifications/:id/retry": "owner",
  "GET /admin/whatsapp/status": "owner",
  "POST /admin/whatsapp/test": "owner",
  // inventory-scan.ts
  "GET /inventory/scan/:barcode": "seller",
  // inventory-stock-adjust.ts
  "POST /admin/stock/adjust": "owner",
  // inventory-variant-update.ts
  "PATCH /admin/variants/:id": "seller",
  // inventory-variants.ts
  "GET /admin/products/:id/variants": "seller",
  "POST /admin/products/:id/variants": "seller",
  "GET /admin/variants/:id/movements": "seller",
  // pages-admin-read-create.ts
  "GET /admin/pages": "owner",
  "POST /admin/pages": "owner",
  "GET /admin/pages/:id": "owner",
  // pages-admin-write.ts
  "DELETE /admin/pages/:id": "owner",
  "PATCH /admin/pages/:id": "owner",
  // pages-translations.ts
  "PUT /admin/pages/:id/translations/:locale": "owner",
  // platform/notifications-proxy.ts
  "GET /platform/notifications": "owner",
  // product-images-crud.ts
  "GET /admin/products/:id/images": "owner",
  "POST /admin/products/:id/images": "owner",
  // product-images-manage.ts
  "DELETE /admin/products/:id/images/:imageId": "owner",
  "PATCH /admin/products/:id/images/reorder": "owner",
  // product-images-search.ts
  "POST /admin/products/:id/images/barcode": "owner",
  "POST /admin/products/:id/images/search": "owner",
  // product-images-upload.ts
  "POST /admin/products/:id/images/upload": "owner",
  // site-settings.ts
  "PATCH /site-settings": "owner",
  "POST /site-settings/upload/favicon": "owner",
  "POST /site-settings/upload/logo": "owner",
};
