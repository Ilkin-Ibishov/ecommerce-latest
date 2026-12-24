// Follow-up to #655: the last raw English keys on "Kim nə etdi" (approved, outcome, source_id) read in plain words.
import { describe, expect, it } from "vitest";
import { readAuditDetails } from "@/components/admin/audit-details";
import { auditFieldLabel, auditValue } from "@/components/admin/audit-format";

const t = (k: string) => k;

describe("raw audit fields", () => {
  it("hides bare ids such as source_id, receipt_id and ids", () => {
    const d = readAuditDetails({ source_id: "66666666-6666-4666-8666-666666666002" });
    expect(d.rows).toEqual([]);
    const r = readAuditDetails({ receipt_id: "a", variant_id: "b", ids: ["c"], quantity: 3, unit_cost: 10 });
    expect(r.rows.map((x) => x.key)).toEqual(["quantity", "unit_cost"]);
  });

  it("names the call log and comment fields and the call result", () => {
    expect(auditFieldLabel(t, "outcome")).toBe("Admin.Audit.fields.outcome");
    expect(auditValue(t, "outcome", "answered")).toBe("Admin.Audit.values.answered");
    expect(auditValue(t, "outcome", "no_answer")).toBe("Admin.Audit.values.no_answer");
    expect(auditFieldLabel(t, "confirmed")).toBe("Admin.Audit.fields.confirmed");
    expect(auditFieldLabel(t, "approved")).toBe("Admin.Audit.fields.approved");
    expect(auditFieldLabel(t, "is_active")).toBe("Admin.Audit.fields.active");
  });
});
