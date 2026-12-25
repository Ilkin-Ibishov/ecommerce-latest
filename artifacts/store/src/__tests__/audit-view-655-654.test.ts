// #655, #654: plain words, risk colours, areas and filters of Kim nə etdi.
import { describe, expect, it } from "vitest";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";
import { actionsInArea, auditArea } from "@/components/admin/audit-areas";
import { auditFieldLabel, auditTone, auditValue } from "@/components/admin/audit-format";
import { actionsFilter, buildAuditHref, parseAuditFilters, presetRange } from "@/pages/admin/audit/audit-filters";
import { auditRowTexts, auditSentence } from "@/components/admin/audit-sentence";

const t = (k: string) => k;

describe("plain words (#655)", () => {
  it("names known fields and keeps unknown ones readable", () => {
    expect(auditFieldLabel(t, "price")).toBe("Admin.Audit.fields.price");
    expect(auditFieldLabel(t, "title.ru")).toBe("Admin.Audit.fields.title (ru)");
    expect(auditFieldLabel(t, "free_delivery_threshold_azn")).toBe("free delivery threshold azn");
  });

  it("translates statuses, reasons, payment sources, permissions and yes/no", () => {
    expect(auditValue(t, "status", "pending")).toBe("Admin.Orders.statusPending");
    expect(auditValue(t, "status", "active")).toBe("Admin.Products.status.filterActive");
    expect(auditValue(t, "status", "hidden")).toBe("Admin.Products.status.hiddenPill");
    expect(auditValue(t, "status", "archived")).toBe("Admin.Products.status.archivedPill");
    expect(auditValue(t, "reason", "damage_write_off")).toBe("Admin.StockReasons.damage_write_off");
    expect(auditValue(t, "write_off_reason", "expired")).toBe("Admin.WriteOffReasons.expired");
    expect(auditValue(t, "paid_from", "cash")).toBe("Admin.Audit.values.cash");
    expect(auditValue(t, "added", ["orders.manage"])).toBe("Admin.Team.perm.orders_manage");
    expect(auditValue(t, "is_on_sale", true)).toBe("Admin.Audit.values.yes");
    expect(auditValue(t, "price", null)).toBe("—");
    expect(auditValue(t, "colors", { primary: "1 2 3" })).toBe("Admin.Audit.values.changed");
    expect(auditValue(t, "status", "something_new")).toBe("something_new");
    expect(auditValue(t, "by", "satio_support")).toBe("Admin.Audit.values.satio_support");
    expect(auditValue(t, "interval", "yearly")).toBe("Admin.Audit.values.year");
  });

  it("colours risky actions red and the rest neutral", () => {
    for (const a of ["delete_product", "void_counter_sale", "cash_owner_take_out", "bank_transfer_out", "auth_denied", "record_expense"]) {
      expect(auditTone(a)).toBe("danger");
    }
    for (const a of ["update_product", "update_order_status", "create_product"]) expect(auditTone(a)).toBe("neutral");
  });

  it("shows no action code or id: a sentence, and the details in plain words", () => {
    const line = { id: "1", created_at: "2026-12-24T05:25:00Z", action: "update_product_price", entity: "product", entity_id: "p-1", changes: { label: "Saat", changes: { price: [10, 11] } }, actor_id: "me", users: null };
    expect(auditSentence(t, "en", line, "me")).toBe("Admin.AuditSentences.update_product_price");
    const rows = auditRowTexts(t, line);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.after).toContain("11.00 AZN");
    expect(JSON.stringify(rows)).not.toContain("p-1");
  });
});

describe("areas (#654)", () => {
  it("puts every known action in an area", () => {
    expect(auditArea("cash_owner_take_out")).toBe("money");
    expect(auditArea("void_counter_sale")).toBe("counter");
    expect(auditArea("adjust_stock")).toBe("stock");
    expect(auditArea("update_order_status")).toBe("orders");
    expect(auditArea("assign_store_role")).toBe("team");
    expect(auditArea("update_product_price")).toBe("storefront");
    expect(auditArea("update_settings")).toBe("settings");
    // #653 actions.
    expect(auditArea("reset_staff_password")).toBe("team");
    expect(auditArea("discounted_counter_sale")).toBe("counter");
    expect(auditArea("change_order_address")).toBe("orders");
    expect(auditArea("set_order_delivery_window")).toBe("orders");
    expect(auditArea("support_session_started")).toBe("settings");
    expect(auditArea("choose_plan")).toBe("settings");
    const other = KNOWN_AUDIT_ACTIONS.filter((a) => auditArea(a) === "other");
    expect(other).toEqual([]);
    expect(actionsInArea("").length).toBe(KNOWN_AUDIT_ACTIONS.length);
  });
});

describe("filters in the URL (#654)", () => {
  it("round-trips person, area, action and dates, and drops bad values", () => {
    const actor = "2c83c2cb-0000-4000-8000-000000000001";
    const href = buildAuditHref({ actor, area: "money", from: "2026-12-01", to: "2026-12-24", page: 2 });
    expect(href).toBe(`/admin/audit?page=2&actor=${actor}&area=money&from=2026-12-01&to=2026-12-24`);
    expect(parseAuditFilters(href.split("?")[1]!)).toEqual({ actor, area: "money", action: "", from: "2026-12-01", to: "2026-12-24", q: "", quick: "" });
    expect(parseAuditFilters("actor=x&area=nope&from=yesterday")).toEqual({ actor: "", area: "", action: "", from: "", to: "", q: "", quick: "" });
  });

  it("filters by one action, or by the actions of an area", () => {
    expect(actionsFilter({ area: "money", action: "cash_top_up" })).toEqual(["cash_top_up"]);
    expect(actionsFilter({ area: "money", action: "" })).toContain("cash_owner_take_out");
    expect(actionsFilter({ area: "", action: "" })).toBeNull();
  });

  it("gives local day ranges for the period buttons", () => {
    const now = new Date(2026, 11, 24, 15, 0);
    expect(presetRange("today", now)).toEqual({ from: "2026-12-24", to: "2026-12-24" });
    expect(presetRange("yesterday", now)).toEqual({ from: "2026-12-23", to: "2026-12-23" });
    expect(presetRange("days7", now)).toEqual({ from: "2026-12-18", to: "2026-12-24" });
    expect(presetRange("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-24" });
  });
});
