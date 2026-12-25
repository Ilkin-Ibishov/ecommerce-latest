// "Kim nə etdi" redesign (owner decision 2026-12-24): one sentence per line, repeats folded, quick filters, support.
import { describe, expect, it } from "vitest";
import az from "@/lib/i18n/messages/az";
import en from "@/lib/i18n/messages/en";
import ru from "@/lib/i18n/messages/ru";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";
import { auditArea } from "@/components/admin/audit-areas";
import { auditHighlight, auditSentence, conjugateForYou, type AuditLine } from "@/components/admin/audit-sentence";
import { groupAuditLines, openSupportUntil, quickActions, relativeDay, splitByDay } from "@/pages/admin/audit/audit-feed";
import { actionsFilter } from "@/pages/admin/audit/audit-filters";
import { readAuditDetails } from "@/components/admin/audit-details";

const tOf = (dict: unknown) => (key: string) =>
  (key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict) as string | undefined) ?? key;
const tAz = tOf(az);

const line = (over: Partial<AuditLine>): AuditLine => ({
  id: "1", created_at: "2026-12-24T05:25:00Z", action: "update_product_price", entity: "product", entity_id: "p-1",
  changes: { label: "Klassik Kişi Saat Dəsti", changes: { price: [145, 139] } }, actor_id: "owner", users: { full_name: "Elvin Quliyev" },
  ...over,
});

describe("sentences", () => {
  it("has a sentence for every known action in az, en and ru, and every az sentence ends with its verb", () => {
    for (const dict of [az, en, ru]) {
      const sentences = (dict as { Admin: { AuditSentences: Record<string, string> } }).Admin.AuditSentences;
      for (const a of KNOWN_AUDIT_ACTIONS) expect(sentences[a], a).toMatch(/\{who\}/);
    }
    for (const a of KNOWN_AUDIT_ACTIONS) expect(az.Admin.AuditSentences[a as keyof typeof az.Admin.AuditSentences], a).toMatch(/[dt][ıiuü]$/);
  });

  it("reads like a person wrote it: you, a named person, Satio support, Satio itself", () => {
    expect(auditSentence(tAz, "az", line({}), "owner")).toBe("Siz Klassik Kişi Saat Dəsti məhsulunun qiymətini dəyişdiniz");
    expect(auditSentence(tAz, "az", line({}), "someone-else")).toBe("Elvin Quliyev Klassik Kişi Saat Dəsti məhsulunun qiymətini dəyişdi");
    expect(auditSentence(tAz, "az", line({ action: "support_session_started", actor_id: null, users: null, changes: { by: "satio_support" } }), "owner"))
      .toBe("Satio dəstəyi mağazanıza giriş açdı");
    expect(auditSentence(tAz, "az", line({ action: "self_delivery_auto_on", actor_id: null, users: null, changes: {} }), "owner"))
      .toBe("Satio kuryer olmadığı üçün “Özüm aparıram” seçimini açdı");
    expect(conjugateForYou("Siz kassadan pul götürdü")).toBe("Siz kassadan pul götürdünüz");
    expect(conjugateForYou("Siz WhatsApp bağlantısını qurdu")).toBe("Siz WhatsApp bağlantısını qurdunuz");
  });

  it("names an older order by its short number, never by an id, and shows old → new money", () => {
    const order = line({ action: "update_order_status", entity: "order", entity_id: "c144bf2c-0000-4000-8000-000000000000", changes: { old_status: "pending", status: "phone_verified" } });
    expect(auditSentence(tAz, "az", order, "x")).toContain("#C144BF2C sifarişinin statusunu dəyişdi");
    expect(auditHighlight(tAz, line({}))).toEqual({ before: "145.00 AZN", after: "139.00 AZN", more: 0 });
  });
});

describe("feed", () => {
  it("folds the same person repeating the same action within 10 minutes, but never deletions", () => {
    const add = (id: string, at: string) => line({ id, action: "add_goods_receipt_line", created_at: at });
    const groups = groupAuditLines([add("a", "2026-12-24T05:20:00Z"), add("b", "2026-12-24T05:15:00Z"), add("c", "2026-12-24T04:00:00Z")]);
    expect(groups.map((g) => g.lines.length)).toEqual([2, 1]);
    const del = (id: string) => line({ id, action: "delete_product" });
    expect(groupAuditLines([del("x"), del("y")])).toHaveLength(2);
  });

  it("splits by local day and names today and yesterday", () => {
    const days = splitByDay(groupAuditLines([line({ id: "a", created_at: "2026-12-24T10:00:00" }), line({ id: "b", action: "x", created_at: "2026-12-23T10:00:00" })]));
    expect(days).toHaveLength(2);
    const now = new Date(2026, 11, 24, 15);
    expect(relativeDay(days[0]!.date, now)).toBe("today");
    expect(relativeDay(days[1]!.date, now)).toBe("yesterday");
  });

  it("quick filters keep to known actions and to the chosen topic", () => {
    expect(quickActions("deleted", KNOWN_AUDIT_ACTIONS)).toContain("delete_product");
    expect(quickActions("moneyOut", KNOWN_AUDIT_ACTIONS)).toContain("cash_owner_take_out");
    expect(quickActions("refused", KNOWN_AUDIT_ACTIONS)).toEqual(expect.arrayContaining(["auth_denied", "reject_customer_return"]));
    expect(actionsFilter({ action: "", area: "money", quick: "discounts" })).toEqual([]);
    expect(auditArea("reorder_brands")).toBe("storefront");
  });

  it("knows when Satio support is in the shop", () => {
    const now = Date.parse("2026-12-24T10:00:00Z");
    const started = line({ action: "support_session_started", changes: { expires_at: "2026-12-24T10:30:00Z" } });
    expect(openSupportUntil([started], now)?.toISOString()).toBe("2026-12-24T10:30:00.000Z");
    expect(openSupportUntil([line({ action: "support_session_ended" }), started], now)).toBeNull();
    expect(openSupportUntil([line({ action: "support_session_started", changes: { expires_at: "2026-12-24T09:00:00Z" } })], now)).toBeNull();
  });
});

describe("details", () => {
  it("hides the backfill mark and a change whose two sides are the same", () => {
    const d = readAuditDetails({ label: "Satıcı", label_backfilled: true, changes: { name: ["Satıcı", "Satıcı"], price: [1, 2] } });
    expect(d.label).toBe("Satıcı");
    expect(d.rows.map((r) => r.key)).toEqual(["price"]);
  });
});
