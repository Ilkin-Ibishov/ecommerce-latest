// #538 (docs/design-notes/rbac-v1.md Appendix A): Orders, delivery, couriers, reservations and returns.
// "METHOD /path" → permission expression ("a|b" any of, "a+b" all of, "OWNER", "TEAM"). Re-exported by
// ../route-permissions.ts; one entry per route.
export const ORDER_ROUTES: Record<string, string> = {
  // admin/courier-reassign.ts
  "GET /admin/couriers/:id/orders": "orders.view",
  "POST /admin/couriers/:id/reassign": "orders.manage",
  // admin/courier-units.ts
  "GET /admin/courier-units": "orders.view",
  "POST /admin/orders/:id/courier-units/receive": "orders.manage",
  "POST /admin/orders/:id/courier-units/not-returned": "money.manage",
  "POST /admin/orders/:id/courier-units/waive": "money.out",
  // admin/delivery-methods.ts
  "GET /admin/delivery-methods": "orders.view|counter.view",
  "POST /admin/delivery-methods": "OWNER",
  "POST /admin/delivery-methods/preset": "OWNER",
  "PATCH /admin/delivery-methods/:id": "OWNER",
  "DELETE /admin/delivery-methods/:id": "OWNER",
  // admin/delivery-schedule.ts
  "GET /admin/delivery-schedule": "OWNER",
  "POST /admin/delivery-schedule/closed-days": "OWNER",
  "DELETE /admin/delivery-schedule/closed-days/:day": "OWNER",
  "POST /admin/delivery-schedule/slots": "OWNER",
  "PATCH /admin/delivery-schedule/slots/:id": "OWNER",
  "DELETE /admin/delivery-schedule/slots/:id": "OWNER",
  // admin/delivery-steps.ts
  "GET /admin/preparing-step": "orders.view",
  // admin/location-link.ts
  "POST /admin/location-link": "orders.manage",
  // admin/manual-orders.ts
  "POST /admin/orders/manual": "orders.manage",
  // admin/order-address.ts
  "PATCH /admin/orders/:id/address": "orders.manage",
  // admin/order-delivery-window.ts
  "PATCH /admin/orders/:id/delivery-window": "orders.manage",
  "GET /admin/orders/:id/delivery-window/history": "orders.view",
  // admin/order-attempts.ts
  "GET /admin/orders/:id/attempts": "orders.view",
  "POST /admin/orders/:id/attempts": "orders.manage",
  "POST /admin/orders/:id/redeliver": "orders.manage",
  "POST /admin/orders/:id/failed-cancel": "orders.cancel",
  // admin/order-calls-transfers.ts
  "POST /admin/orders/:id/calls": "orders.manage",
  "POST /admin/orders/:id/transfers": "orders.manage",
  "POST /admin/orders/:id/transfers/:transferId/void": "money.out",
  // admin/order-carrier.ts
  "GET /admin/self-delivery": "orders.view",
  "POST /admin/orders/:id/carrier": "orders.manage",
  "POST /admin/orders/:id/self-delivered": "orders.manage",
  // admin/order-courier.ts
  "GET /admin/couriers": "orders.view",
  "POST /admin/orders/:id/courier": "orders.manage",
  // admin/order-edit.ts
  "PATCH /admin/orders/:id": "orders.manage",
  // admin/order-handoff.ts
  "POST /admin/orders/:id/handoff": "orders.manage",
  // admin/orders.ts
  "GET /admin/orders/export": "OWNER",
  "GET /admin/orders/aged-holds": "orders.view",
  "PATCH /admin/orders/:id/status": "orders.manage",
  "PATCH /admin/orders/:id/notes": "OWNER",
  "GET /admin/orders/:id/notifications": "OWNER",
  // admin/reservations-aged-create.ts
  "GET /admin/reservations/aged": "refunds.approve",
  "POST /admin/reservations": "orders.manage|counter.manage",
  // admin/reservations-list.ts
  "GET /admin/reservations": "orders.view|counter.view",
  // admin/reservations-payment-fulfil.ts
  "POST /admin/reservations/:id/payment": "orders.manage|counter.manage",
  "POST /admin/reservations/:id/fulfil": "orders.manage|counter.manage",
  // admin/reservations-release-price.ts
  "POST /admin/reservations/:id/release": "refunds.approve",
  "PATCH /admin/reservations/:id/price": "discounts.override",
  // admin/returns.ts
  "GET /admin/returns/source": "orders.manage|counter.manage",
  "POST /admin/returns/preview": "orders.manage|counter.manage",
  "POST /admin/returns": "orders.manage|counter.manage",
  "GET /admin/returns": "orders.view|counter.view",
  "GET /admin/returns/:id": "orders.view|counter.view",
  "POST /admin/returns/:id/exchange": "orders.manage|counter.manage",
  "POST /admin/returns/:id/approve": "refunds.approve",
  "POST /admin/returns/:id/reject": "refunds.approve",
};
