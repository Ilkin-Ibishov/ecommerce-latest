/**
 * #537 (docs/archive/design-notes/rbac-v1.md §4, §9.1): the permission keys of the role catalog, in catalog order. The
 * database table public.permissions is the source; tests/unit/rbac-permissions.test.ts keeps this list equal to the
 * seed in supabase/migrations/20261221100000_rbac_catalog.sql and 20270102120000_sales_attribute.sql.
 */
export const PERMISSIONS = [
  "products.view", "products.manage", "stock.view", "stock.manage", "counter.view", "counter.manage",
  "orders.view", "orders.manage", "money.view", "money.manage", "coupons.view", "coupons.manage",
  "storefront.view", "storefront.manage", "employees.view", "employees.manage", "customers.view",
  "refunds.approve", "money.out", "discounts.override", "stock.adjust", "orders.cancel",
  "orders.delivery_fee", "reviews.moderate", "sales.attribute",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}
