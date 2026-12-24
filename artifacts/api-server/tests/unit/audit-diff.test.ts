// #651: the audit log keeps only what changed, as { field: [old, new] }.
import { describe, expect, it } from "vitest";
import { auditDiff, sameAuditValue } from "../../src/lib/audit-diff";

describe("auditDiff", () => {
  it("keeps only the fields that changed, with old and new values", () => {
    expect(auditDiff({ price: 45, original_price: null, is_on_sale: false }, { price: 39, original_price: null, is_on_sale: false }))
      .toEqual({ price: [45, 39] });
  });

  it("logs nothing when nothing changed", () => {
    expect(auditDiff({ price: 45, sku: "A" }, { price: 45, sku: "A" })).toEqual({});
  });

  it("treats a numeric column read as a string as the same number", () => {
    expect(auditDiff({ price: "45.00" }, { price: 45 })).toEqual({});
    expect(sameAuditValue("45.50", 45.5)).toBe(true);
  });

  it("compares nested values by content, not key order", () => {
    expect(auditDiff({ colors: { primary: "1 2 3", accent: "4 5 6" } }, { colors: { accent: "4 5 6", primary: "1 2 3" } }))
      .toEqual({});
    expect(auditDiff({ colors: { primary: "1 2 3" } }, { colors: { primary: "9 9 9" } }))
      .toEqual({ colors: [{ primary: "1 2 3" }, { primary: "9 9 9" }] });
  });

  it("compares only keys present in the new values (a partial update)", () => {
    expect(auditDiff({ price: 45, sku: "A" }, { sku: "B" })).toEqual({ sku: ["A", "B"] });
  });

  it("treats a missing old value as null (a new translation)", () => {
    expect(auditDiff({}, { "title.ru": "Красная коробка" })).toEqual({ "title.ru": [null, "Красная коробка"] });
    expect(auditDiff(null, { "title.az": null })).toEqual({});
  });

  it("limits the comparison to the keys given", () => {
    expect(auditDiff({ a: 1, b: 1 }, { a: 2, b: 2 }, ["a"])).toEqual({ a: [1, 2] });
  });

  it("compares arrays in order (categories are sorted by the snapshot)", () => {
    expect(auditDiff({ categories: ["a", "b"] }, { categories: ["a", "b"] })).toEqual({});
    expect(auditDiff({ categories: ["a"] }, { categories: ["a", "c"] })).toEqual({ categories: [["a"], ["a", "c"]] });
  });
});
