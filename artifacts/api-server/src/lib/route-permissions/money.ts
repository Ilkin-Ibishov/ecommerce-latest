// #538 (docs/design-notes/rbac-v1.md Appendix A): Till (counter), cash box, courier cash, bank, expenses and money reports.
// "METHOD /path" → permission expression ("a|b" any of, "a+b" all of, "OWNER", "TEAM"). Re-exported by
// ../route-permissions.ts; one entry per route.
export const MONEY_ROUTES: Record<string, string> = {
  // admin/bank.ts
  "GET /admin/bank": "money.view",
  "POST /admin/bank/start": "money.manage",
  "PUT /admin/bank/settings": "OWNER",
  "POST /admin/bank/payouts": "money.manage",
  "POST /admin/bank/payouts/:id/reverse": "money.out",
  "POST /admin/bank/movements": "money.manage",
  "POST /admin/bank/movements/:id/reverse": "money.out",
  "POST /admin/bank/checks": "money.manage",
  // admin/payment-channels.ts (#407 PR 3)
  "GET /admin/payment-channels": "counter.view|orders.view|money.view",
  "POST /admin/payment-channels": "OWNER",
  "PUT /admin/payment-channels/settings": "OWNER",
  "PATCH /admin/payment-channels/:id": "OWNER",
  "GET /admin/payment-channels/:id/rates": "OWNER",
  "POST /admin/payment-channels/:id/rates": "OWNER",
  // admin/cash-box.ts
  "GET /admin/cash/box": "counter.view",
  "GET /admin/cash/people": "counter.view",
  "POST /admin/cash/start": "money.manage",
  "POST /admin/cash/counts": "counter.manage",
  "POST /admin/cash/closes": "counter.manage",
  "GET /admin/cash/closes": "money.view",
  "POST /admin/cash/closes/:id/approve": "money.manage",
  // admin/cash-movements.ts
  "GET /admin/cash/movements": "money.view",
  "POST /admin/cash/movements": "counter.manage",
  "POST /admin/cash/movements/:id/reverse": "money.out",
  // admin/counter-customers.ts
  "GET /admin/counter/customers": "counter.view",
  "POST /admin/counter/customers": "counter.manage",
  "GET /admin/counter/customers/:id": "counter.view",
  "PATCH /admin/counter/customers/:id/limit": "OWNER",
  "POST /admin/counter/customers/:id/repayments": "counter.manage",
  "POST /admin/counter/customers/:id/write-offs": "money.out",
  "POST /admin/counter/debt-entries/:id/reverse": "money.out",
  "GET /admin/counter/debts": "counter.view",
  // admin/counter-favorites.ts (#578)
  "GET /admin/counter/favorites": "counter.view",
  "POST /admin/counter/favorites": "products.manage",
  "DELETE /admin/counter/favorites/:productId": "products.manage",
  // admin/counter-lookup.ts
  "GET /admin/counter/lookup": "counter.view",
  // A read: the text travels in the body.
  "POST /admin/counter/lookup": "counter.view",
  "GET /admin/counter/bundles": "counter.view",
  "POST /admin/counter/installment-quote": "counter.view|counter.manage",
  // admin/counter-sales.ts
  "POST /admin/counter/sales": "counter.manage",
  "GET /admin/counter/sales": "counter.view",
  "GET /admin/counter/sales/:id": "counter.view",
  "POST /admin/counter/sales/:id/void": "refunds.approve",
  "POST /admin/counter/sales/:id/withdraw": "counter.manage",
  "POST /admin/counter/sales/:id/post-pending": "discounts.override",
  "GET /admin/counter/flagged": "money.view",
  // admin/counter-settings.ts
  "GET /admin/counter/settings": "counter.view",
  "PUT /admin/counter/settings": "OWNER",
  // admin/courier-handovers.ts
  "GET /admin/couriers/cash": "counter.view",
  "GET /admin/couriers/:id/orders-to-settle": "counter.view",
  "POST /admin/couriers/:id/debt-write-offs": "money.out",
  "GET /admin/courier-handovers": "money.view",
  "POST /admin/courier-handovers": "counter.manage",
  "POST /admin/courier-handovers/:id/confirm": "money.manage",
  "POST /admin/courier-handovers/:id/reopen": "money.manage",
  // admin/dashboard.ts
  "GET /admin/dashboard/summary": "money.view",
  // admin/loss-report.ts
  "GET /admin/reports/losses": "money.view",
  // admin/money.ts
  "GET /admin/money/summary": "money.view",
  "GET /admin/money/activity": "money.view",
  "POST /admin/expenses": "counter.manage|money.out",
  "POST /admin/expenses/:id/reverse": "money.out",
  // admin/margins.ts
  "GET /admin/reports/margins": "money.view", // not in Appendix A; margins are money.view (§4.1)
  "GET /admin/margins": "money.view", // alias of /admin/reports/margins
};
