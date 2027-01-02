import { isPermission, type Permission } from "@workspace/common";
import type { StoreRole } from "@workspace/api-client-react";
import type { MessageKey } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/fill";
import { userErrorKey } from "@/components/admin/user-error-key";
import type { EditorModule } from "@/lib/team/permission-catalog";
import type { TeamRefusal } from "@/lib/team/team-api";

/**
 * #542: words for the catalog keys, modules and templates (typed, so a missing dictionary entry fails typecheck),
 * and the §13.4 refusals as plain sentences. The database's label_key columns name the same things; the screens use
 * these typed keys because the dictionaries cannot hold a dotted key such as "rbac.template.seller.description".
 */
type T = (key: MessageKey) => string;

export const PERMISSION_LABEL_KEYS: Record<Permission, MessageKey> = {
  "products.view": "Admin.Team.perm.products_view",
  "products.manage": "Admin.Team.perm.products_manage",
  "stock.view": "Admin.Team.perm.stock_view",
  "stock.manage": "Admin.Team.perm.stock_manage",
  "counter.view": "Admin.Team.perm.counter_view",
  "counter.manage": "Admin.Team.perm.counter_manage",
  "orders.view": "Admin.Team.perm.orders_view",
  "orders.manage": "Admin.Team.perm.orders_manage",
  "money.view": "Admin.Team.perm.money_view",
  "money.manage": "Admin.Team.perm.money_manage",
  "coupons.view": "Admin.Team.perm.coupons_view",
  "coupons.manage": "Admin.Team.perm.coupons_manage",
  "storefront.view": "Admin.Team.perm.storefront_view",
  "storefront.manage": "Admin.Team.perm.storefront_manage",
  "employees.view": "Admin.Team.perm.employees_view",
  "employees.manage": "Admin.Team.perm.employees_manage",
  "customers.view": "Admin.Team.perm.customers_view",
  "refunds.approve": "Admin.Team.perm.refunds_approve",
  "money.out": "Admin.Team.perm.money_out",
  "discounts.override": "Admin.Team.perm.discounts_override",
  "stock.adjust": "Admin.Team.perm.stock_adjust",
  "orders.cancel": "Admin.Team.perm.orders_cancel",
  "orders.delivery_fee": "Admin.Team.perm.orders_delivery_fee",
  "reviews.moderate": "Admin.Team.perm.reviews_moderate",
  "sales.attribute": "Admin.Team.perm.sales_attribute",
};

export const SENSITIVE_TEXT_KEYS: Partial<Record<Permission, MessageKey>> = {
  "refunds.approve": "Admin.Team.sens.refunds_approve",
  "money.out": "Admin.Team.sens.money_out",
  "discounts.override": "Admin.Team.sens.discounts_override",
  "stock.adjust": "Admin.Team.sens.stock_adjust",
  "orders.cancel": "Admin.Team.sens.orders_cancel",
  "orders.delivery_fee": "Admin.Team.sens.orders_delivery_fee",
  "reviews.moderate": "Admin.Team.sens.reviews_moderate",
  "sales.attribute": "Admin.Team.sens.sales_attribute",
};

export const MODULE_KEYS: Record<EditorModule, { label: MessageKey; help: MessageKey }> = {
  products: { label: "Admin.Team.module.products", help: "Admin.Team.module.products_help" },
  stock: { label: "Admin.Team.module.stock", help: "Admin.Team.module.stock_help" },
  counter: { label: "Admin.Team.module.counter", help: "Admin.Team.module.counter_help" },
  orders: { label: "Admin.Team.module.orders", help: "Admin.Team.module.orders_help" },
  money: { label: "Admin.Team.module.money", help: "Admin.Team.module.money_help" },
  coupons: { label: "Admin.Team.module.coupons", help: "Admin.Team.module.coupons_help" },
  storefront: { label: "Admin.Team.module.storefront", help: "Admin.Team.module.storefront_help" },
  employees: { label: "Admin.Team.module.employees", help: "Admin.Team.module.employees_help" },
  customers: { label: "Admin.Team.module.customers", help: "Admin.Team.module.customers_help" },
};

export const LEVEL_KEYS: readonly MessageKey[] = ["Admin.Team.level0", "Admin.Team.level1", "Admin.Team.level2"];

export const TEMPLATE_KEYS: Record<string, { label: MessageKey; text: MessageKey }> = {
  seller: { label: "Admin.Team.templates.seller", text: "Admin.Team.templates.seller_text" },
  cashier: { label: "Admin.Team.templates.cashier", text: "Admin.Team.templates.cashier_text" },
  order_desk: { label: "Admin.Team.templates.order_desk", text: "Admin.Team.templates.order_desk_text" },
  stockkeeper: { label: "Admin.Team.templates.stockkeeper", text: "Admin.Team.templates.stockkeeper_text" },
  marketer: { label: "Admin.Team.templates.marketer", text: "Admin.Team.templates.marketer_text" },
  accountant: { label: "Admin.Team.templates.accountant", text: "Admin.Team.templates.accountant_text" },
  manager: { label: "Admin.Team.templates.manager", text: "Admin.Team.templates.manager_text" },
};

export function permissionLabel(t: T, key: string): string {
  return isPermission(key) ? t(PERMISSION_LABEL_KEYS[key]) : key;
}

/** A template's name; a template a newer API added without words here shows its key. */
export function templateLabel(t: T, key: string | null): string {
  return key && TEMPLATE_KEYS[key] ? t(TEMPLATE_KEYS[key].label) : key ?? "";
}

/**
 * BA-7: the store's default role is named "Satıcı" in the database; other locales show the Seller template's name
 * while the owner has not renamed it.
 */
export function roleDisplayName(t: T, role: Pick<StoreRole, "name" | "is_default" | "source_template_key">): string {
  return role.is_default && role.source_template_key === "seller" && /^Satıcı( \(\d+\))?$/.test(role.name)
    ? templateLabel(t, "seller")
    : role.name;
}

const names = (members: { full_name: string | null }[] | undefined, fallback: string) =>
  (members ?? []).map((m) => m.full_name || fallback).join(", ");

/**
 * A refused call as one sentence for the screen. role_in_use names the role's members (S15), invalid_permission_set
 * the keys whose required key is missing (S45); every other code has its own message (§13.4).
 */
export function refusalMessage(t: T, refusal: TeamRefusal, ctx: { roleName?: string } = {}): string {
  if (refusal.error === "role_in_use" && refusal.members?.length) {
    return `${fill(t("Admin.Team.inUseTitle"), { name: ctx.roleName ?? "" })}. ${fill(t("Admin.Team.inUseText"), {
      count: refusal.members.length, names: names(refusal.members, t("Admin.Users.noName")),
    })}`;
  }
  if (refusal.error === "invalid_permission_set" && refusal.missing?.length) {
    return refusal.missing
      .map((m) => fill(t("Admin.Team.missingRequires"), { key: permissionLabel(t, m.key), requires: permissionLabel(t, m.requires) }))
      .join(" ");
  }
  return t(userErrorKey(refusal.error));
}
