import { PERMISSIONS, type Permission } from "@workspace/common";
import type { AdminAccess } from "@/lib/admin-access";

/** #541 (rbac-v1.md §5.1): the seven role templates, as seeded by F1. */
export const TEMPLATES: Record<string, Permission[]> = {
  seller: ["stock.view", "stock.manage", "counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate"],
  cashier: ["stock.view", "counter.view", "counter.manage"],
  order_desk: ["products.view", "stock.view", "orders.view", "orders.manage"],
  stockkeeper: ["products.view", "stock.view", "stock.manage", "stock.adjust"],
  marketer: ["products.view", "coupons.view", "coupons.manage", "storefront.view", "storefront.manage", "reviews.moderate"],
  accountant: ["counter.view", "orders.view", "money.view", "money.manage", "money.out"],
  manager: PERMISSIONS.filter((p) => !["employees.manage", "money.out", "orders.delivery_fee"].includes(p)),
};

export const role = (permissions: readonly Permission[]): AdminAccess => ({
  role: "staff", storeRole: { id: "r", name: "Rol" }, permissions, features: { role_editor: false }, legacy: false,
});
