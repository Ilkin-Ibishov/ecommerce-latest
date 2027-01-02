import { PERMISSIONS, type Permission } from "@workspace/common";

/**
 * #542 (docs/design-notes/rbac-v1.md §4, §8.1, S45): the permission catalog as the role editor needs it. It mirrors
 * the seed of supabase/migrations/20261221100000_rbac_catalog.sql and 20270102120000_sales_attribute.sql
 * (module, kind and the one key each key requires);
 * src/__tests__/team-role-editor.test.ts keeps the two equal. The server refuses a set that is not closed under
 * `requires` (422 invalid_permission_set), so the editor closes it: turning a key on turns on what it requires,
 * turning a key off turns off every key that needs it.
 */
export type PermissionKind = "view" | "manage" | "sensitive";

export interface CatalogEntry {
  key: Permission;
  module: string;
  kind: PermissionKind;
  requires: Permission | null;
}

const entry = (key: Permission, kind: PermissionKind, requires: Permission | null): CatalogEntry => ({
  key, module: key.split(".")[0], kind, requires,
});

export const PERMISSION_CATALOG: readonly CatalogEntry[] = [
  entry("products.view", "view", null), entry("products.manage", "manage", "products.view"),
  entry("stock.view", "view", null), entry("stock.manage", "manage", "stock.view"),
  entry("counter.view", "view", null), entry("counter.manage", "manage", "counter.view"),
  entry("orders.view", "view", null), entry("orders.manage", "manage", "orders.view"),
  entry("money.view", "view", null), entry("money.manage", "manage", "money.view"),
  entry("coupons.view", "view", null), entry("coupons.manage", "manage", "coupons.view"),
  entry("storefront.view", "view", null), entry("storefront.manage", "manage", "storefront.view"),
  entry("employees.view", "view", null), entry("employees.manage", "manage", "employees.view"),
  entry("customers.view", "view", null),
  { key: "refunds.approve", module: "orders", kind: "sensitive", requires: "orders.view" },
  { key: "money.out", module: "money", kind: "sensitive", requires: "money.view" },
  { key: "discounts.override", module: "counter", kind: "sensitive", requires: "counter.manage" },
  { key: "stock.adjust", module: "stock", kind: "sensitive", requires: "stock.manage" },
  { key: "orders.cancel", module: "orders", kind: "sensitive", requires: "orders.manage" },
  { key: "orders.delivery_fee", module: "orders", kind: "sensitive", requires: "orders.manage" },
  { key: "reviews.moderate", module: "reviews", kind: "sensitive", requires: null },
  { key: "sales.attribute", module: "orders", kind: "sensitive", requires: null },
];

const BY_KEY = new Map<Permission, CatalogEntry>(PERMISSION_CATALOG.map((e) => [e.key, e]));

/** The editor's rows: one per module with a view key (customers has no manage key), then the sensitive switches. */
export const EDITOR_MODULES = ["products", "stock", "counter", "orders", "money", "coupons", "storefront", "employees", "customers"] as const;
export type EditorModule = (typeof EDITOR_MODULES)[number];
export const SENSITIVE_KEYS: readonly Permission[] = PERMISSION_CATALOG.filter((e) => e.kind === "sensitive").map((e) => e.key);

/** 0 = does not see, 1 = views, 2 = manages. */
export type ModuleLevel = 0 | 1 | 2;

export function requiresOf(key: Permission): Permission | null {
  return BY_KEY.get(key)?.requires ?? null;
}

/** Known keys only, without duplicates, in catalog order (what the API sends and what the editor compares). */
export function normalizeKeys(keys: Iterable<string>): Permission[] {
  const wanted = new Set(keys);
  return PERMISSIONS.filter((p) => wanted.has(p));
}

export interface KeyChange {
  keys: Permission[];
  /** Keys turned on or off besides the one asked for, for the hint under the editor. */
  alsoAdded: Permission[];
  alsoRemoved: Permission[];
}

function change(before: readonly Permission[], after: Set<Permission>, asked: readonly Permission[]): KeyChange {
  const keys = normalizeKeys(after);
  return {
    keys,
    alsoAdded: keys.filter((k) => !before.includes(k) && !asked.includes(k)),
    alsoRemoved: normalizeKeys(before).filter((k) => !after.has(k) && !asked.includes(k)),
  };
}

/** Turns a key on with everything it requires (the chain of `requires`). */
export function addKey(keys: readonly Permission[], key: Permission): KeyChange {
  const next = new Set(keys);
  for (let k: Permission | null = key; k && !next.has(k); k = requiresOf(k)) next.add(k);
  return change(keys, next, [key]);
}

/** Turns a key off with every key that requires it, directly or through another key. */
export function removeKey(keys: readonly Permission[], key: Permission): KeyChange {
  const next = new Set(keys);
  const drop = (k: Permission) => {
    if (!next.delete(k)) return;
    for (const e of PERMISSION_CATALOG) if (e.requires === k) drop(e.key);
  };
  drop(key);
  return change(keys, next, [key]);
}

export function toggleKey(keys: readonly Permission[], key: Permission): KeyChange {
  return keys.includes(key) ? removeKey(keys, key) : addKey(keys, key);
}

const viewKey = (m: EditorModule) => `${m}.view` as Permission;
const manageKey = (m: EditorModule): Permission | null => {
  const key = `${m}.manage`;
  return BY_KEY.has(key as Permission) ? (key as Permission) : null;
};

/** The levels a module row offers: customers only "does not see" and "views". */
export function moduleLevels(m: EditorModule): ModuleLevel[] {
  return manageKey(m) ? [0, 1, 2] : [0, 1];
}

export function moduleLevel(keys: readonly Permission[], m: EditorModule): ModuleLevel {
  const manage = manageKey(m);
  if (manage && keys.includes(manage)) return 2;
  return keys.includes(viewKey(m)) ? 1 : 0;
}

/** Sets a module row: lowering it turns off the sensitive actions that need the higher level. */
export function setModuleLevel(keys: readonly Permission[], m: EditorModule, level: ModuleLevel): KeyChange {
  const manage = manageKey(m);
  const own = manage ? [viewKey(m), manage] : [viewKey(m)];
  let next: Permission[];
  if (level === 0) next = removeKey(keys, viewKey(m)).keys;
  else if (level === 2 && manage) next = addKey(keys, manage).keys;
  else next = manage ? removeKey(addKey(keys, viewKey(m)).keys, manage).keys : addKey(keys, viewKey(m)).keys;
  return change(keys, new Set(next), own);
}

/** The keys whose required key is missing (the body of 422 invalid_permission_set); empty for a closed set. */
export function missingRequires(keys: readonly Permission[]): { key: Permission; requires: Permission }[] {
  return normalizeKeys(keys).flatMap((key) => {
    const requires = requiresOf(key);
    return requires && !keys.includes(requires) ? [{ key, requires }] : [];
  });
}

export function isSubset(keys: readonly Permission[], of: readonly Permission[]): boolean {
  return keys.every((k) => of.includes(k));
}

/** S20: what saving changes, in catalog order. */
export function diffKeys(before: readonly Permission[], after: readonly Permission[]): { added: Permission[]; removed: Permission[] } {
  return {
    added: normalizeKeys(after).filter((k) => !before.includes(k)),
    removed: normalizeKeys(before).filter((k) => !after.includes(k)),
  };
}
