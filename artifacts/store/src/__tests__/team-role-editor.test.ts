import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISSIONS, type Permission } from "@workspace/common";
import {
  PERMISSION_CATALOG, SENSITIVE_KEYS, addKey, diffKeys, missingRequires, moduleLevel, moduleLevels, normalizeKeys,
  removeKey, setModuleLevel, toggleKey,
} from "@/lib/team/permission-catalog";
import { isLoss, roleChangeLines } from "@/lib/team/role-changes";
import { freeRoleName, roleNameProblem } from "@/lib/team/team-rules";
import { TEMPLATES } from "./helpers/rbac-templates";

/** #542 (rbac-v1.md §4, §8.1, S45): the role editor keeps every set closed under `requires`, like the database. */
const seed = readFileSync(join(__dirname, "../../../../supabase/migrations/20261221100000_rbac_catalog.sql"), "utf8")
  + readFileSync(join(__dirname, "../../../../supabase/migrations/20270102120000_sales_attribute.sql"), "utf8");
const role = (name: string, permissions: Permission[], id = name) => ({
  id, name, description: null, source_template_key: null, is_default: false, permissions, member_count: 0, members: [],
});

describe("#542 permission catalog mirror", () => {
  it("has the seed's module, kind and required key for each catalog key", () => {
    const rows = [...seed.matchAll(/\('([a-z_.]+)',\s*'([a-z]+)',\s*'([a-z]+)',\s*(NULL|'[a-z_.]+'),/g)]
      .map(([, key, module, kind, requires]) => ({ key, module, kind, requires: requires === "NULL" ? null : requires.slice(1, -1) }));
    expect(rows).toHaveLength(25);
    expect(PERMISSION_CATALOG.map((e) => ({ ...e }))).toEqual(rows);
    expect(PERMISSION_CATALOG.map((e) => e.key)).toEqual([...PERMISSIONS]);
  });

  it("every template is closed, so a copy saves without a change", () => {
    for (const keys of Object.values(TEMPLATES)) expect(missingRequires(keys)).toEqual([]);
  });
});

describe("#542 closed-set editing", () => {
  it("turning on a sensitive action turns on the chain it requires", () => {
    const r = addKey([], "orders.cancel");
    expect(r.keys).toEqual(["orders.view", "orders.manage", "orders.cancel"]);
    expect(r.alsoAdded).toEqual(["orders.view", "orders.manage"]);
    expect(addKey([], "discounts.override").keys).toEqual(["counter.view", "counter.manage", "discounts.override"]);
    expect(addKey([], "reviews.moderate").keys).toEqual(["reviews.moderate"]);
  });

  it("turning off a key turns off every key that needs it, directly or through another key", () => {
    const full = normalizeKeys(["orders.view", "orders.manage", "orders.cancel", "orders.delivery_fee", "refunds.approve", "stock.view"]);
    const r = removeKey(full, "orders.view");
    expect(r.keys).toEqual(["stock.view"]);
    expect(r.alsoRemoved).toEqual(["orders.manage", "refunds.approve", "orders.cancel", "orders.delivery_fee"]);
    expect(removeKey(full, "orders.manage").keys).toEqual(["stock.view", "orders.view", "refunds.approve"]);
  });

  it("a role with orders.cancel but without orders.manage cannot be built (acceptance criterion)", () => {
    let keys = addKey([], "orders.cancel").keys;
    keys = setModuleLevel(keys, "orders", 1).keys;
    expect(keys).toEqual(["orders.view"]);
    expect(keys.includes("orders.cancel")).toBe(false);
    expect(missingRequires(["orders.view", "orders.cancel"])).toEqual([{ key: "orders.cancel", requires: "orders.manage" }]);
  });

  it("module rows: three levels, customers only two; lowering drops the sensitive actions above the new level", () => {
    expect(moduleLevels("stock")).toEqual([0, 1, 2]);
    expect(moduleLevels("customers")).toEqual([0, 1]);
    let keys = addKey([], "stock.adjust").keys;
    expect(moduleLevel(keys, "stock")).toBe(2);
    const down = setModuleLevel(keys, "stock", 1);
    expect(down.keys).toEqual(["stock.view"]);
    expect(down.alsoRemoved).toEqual(["stock.adjust"]);
    keys = setModuleLevel(down.keys, "stock", 2).keys;
    expect(keys).toEqual(["stock.view", "stock.manage"]);
    expect(setModuleLevel(keys, "stock", 0).keys).toEqual([]);
    expect(setModuleLevel([], "customers", 1).keys).toEqual(["customers.view"]);
    expect(setModuleLevel([], "money", 2).alsoAdded).toEqual([]);
  });

  it("any sequence of edits keeps the set closed", () => {
    let keys: Permission[] = [];
    const steps: ((k: Permission[]) => Permission[])[] = [
      (k) => toggleKey(k, "money.out").keys,
      (k) => setModuleLevel(k, "counter", 2).keys,
      (k) => toggleKey(k, "discounts.override").keys,
      (k) => setModuleLevel(k, "money", 0).keys,
      (k) => setModuleLevel(k, "counter", 1).keys,
      (k) => toggleKey(k, "orders.delivery_fee").keys,
      (k) => toggleKey(k, "orders.delivery_fee").keys,
    ];
    for (const step of steps) {
      keys = step(keys);
      expect(missingRequires(keys)).toEqual([]);
    }
    // Turning a key off keeps what it required: the parents stay until the owner lowers the section.
    expect(keys).toEqual(["counter.view", "orders.view", "orders.manage"]);
  });

  it("only the sensitive keys get switches", () => {
    expect(SENSITIVE_KEYS).toEqual([
      "refunds.approve", "money.out", "discounts.override", "stock.adjust", "orders.cancel", "orders.delivery_fee", "reviews.moderate",
      "sales.attribute",
    ]);
  });
});

describe("#542 S20 confirmation content", () => {
  it("lists module moves and sensitive switches, losses marked", () => {
    const before = TEMPLATES.seller;
    const after = addKey(setModuleLevel(before, "stock", 1).keys, "orders.cancel").keys;
    const lines = roleChangeLines(before, after);
    expect(lines).toEqual([
      { kind: "level", module: "stock", from: 2, to: 1 },
      { kind: "on", key: "orders.cancel" },
    ]);
    expect(lines.map(isLoss)).toEqual([true, false]);
    expect(diffKeys(before, after)).toEqual({ added: ["orders.cancel"], removed: ["stock.manage"] });
    expect(roleChangeLines(before, before)).toEqual([]);
  });
});

describe("#542 role names (S27, RB011)", () => {
  const roles = [role("Satıcı", TEMPLATES.seller), role("Kassir", TEMPLATES.cashier)];
  it("refuses an empty, too long or taken name, case- and space-insensitively", () => {
    expect(roleNameProblem(roles, "  ", null)).toBe("empty");
    expect(roleNameProblem(roles, "x".repeat(61), null)).toBe("too_long");
    expect(roleNameProblem(roles, " kassir ", null)).toBe("taken");
    expect(roleNameProblem(roles, "Kassir", "Kassir")).toBeNull();
    expect(roleNameProblem(roles, "Anbardar", null)).toBeNull();
  });
  it("a new role from a template gets a free name", () => {
    expect(freeRoleName(roles, "Kassir")).toBe("Kassir 2");
    expect(freeRoleName([...roles, role("Kassir 2", [])], "Kassir")).toBe("Kassir 3");
    expect(freeRoleName(roles, "Menecer")).toBe("Menecer");
  });
});
