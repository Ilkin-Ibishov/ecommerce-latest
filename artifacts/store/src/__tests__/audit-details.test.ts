// #651, #652: an audit line shows old → new rows, the saved name, and names in place of person ids.
import { describe, expect, it } from "vitest";
import { fallbackAuditLabel, isAuditDeleteAction, readAuditDetails } from "@/components/admin/audit-details";

describe("readAuditDetails", () => {
  it("reads the new shape: label, changes and context keys", () => {
    const d = readAuditDetails({ label: "Qırmızı qutu", changes: { stock: [73, 70] }, reason: "damage_write_off" });
    expect(d.label).toBe("Qırmızı qutu");
    expect(d.rows).toEqual([
      { key: "stock", before: 73, after: 70, isChange: true },
      { key: "reason", value: "damage_write_off", isChange: false },
    ]);
  });

  it("reads legacy pairs as old → new rows", () => {
    expect(readAuditDetails({ old_status: "pending", status: "confirmed" }).rows)
      .toEqual([{ key: "status", before: "pending", after: "confirmed", isChange: true }]);
    expect(readAuditDetails({ old_fee: 3, new_fee: 5, old_total: 40, new_total: 42 }).rows.map((r) => r.key))
      .toEqual(["fee", "total"]);
    expect(readAuditDetails({ old: null, new: 50 }).rows).toEqual([{ key: "value", before: null, after: 50, isChange: true }]);
  });

  it("shows role names and hides the role ids beside them", () => {
    const d = readAuditDetails({ old_role_id: "r1", old_role_name: "Satıcı", new_role_id: "r2", new_role_name: "Kassir" });
    expect(d.rows).toEqual([{ key: "role_name", before: "Satıcı", after: "Kassir", isChange: true }]);
  });

  it("shows a courier's name in place of the id", () => {
    const d = readAuditDetails({
      courier_id: "c2", old_courier_id: "c1", courier_name: "Aysel", old_courier_name: "Rauf", old_status: "pending",
    });
    expect(d.rows.map((r) => [r.key, r.before ?? r.value, r.after])).toEqual([
      ["courier_name", "Rauf", "Aysel"],
      ["old_status", "pending", undefined],
    ]);
  });

  it("keeps an old free-form line readable", () => {
    const d = readAuditDetails({ stock: 73, target: 73, reason: "damage_write_off" });
    expect(d.label).toBeNull();
    expect(d.rows).toHaveLength(3);
    expect(readAuditDetails(null)).toEqual({ label: null, rows: [] });
    expect(readAuditDetails({})).toEqual({ label: null, rows: [] });
  });
});

describe("delete lines and order names", () => {
  it("knows delete actions", () => {
    expect(isAuditDeleteAction("delete_product")).toBe(true);
    expect(isAuditDeleteAction("bulk_delete_products")).toBe(true);
    expect(isAuditDeleteAction("update_product")).toBe(false);
  });
  it("names an older order line by its short number", () => {
    expect(fallbackAuditLabel("order", "2c83c2cb-0000-4000-8000-000000000000")).toBe("#2C83C2CB");
    expect(fallbackAuditLabel("product", "x")).toBeNull();
  });
});
