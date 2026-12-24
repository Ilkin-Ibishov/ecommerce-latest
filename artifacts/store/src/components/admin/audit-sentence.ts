import type { MessageKey } from "@/lib/i18n/messages";
import { formatAzn } from "@/lib/format-money";
import { auditFieldLabel, auditValue } from "@/components/admin/audit-format";
import { fallbackAuditLabel, readAuditDetails, type AuditChangeRow } from "@/components/admin/audit-details";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";

const KNOWN = new Set<string>(KNOWN_AUDIT_ACTIONS);

/**
 * "Kim nə etdi" redesign: every line reads as one plain sentence ("Siz Klassik saat məhsulunun qiymətini
 * dəyişdiniz") with, where it helps, one highlight (old → new, or an amount). No ids or codes reach the page.
 */
type T = (key: MessageKey) => string;

export interface AuditLine {
  id: string;
  created_at: string;
  action: string;
  actor_id?: string | null;
  entity: string | null;
  entity_id: string | null;
  changes?: Record<string, unknown> | null;
  users?: { full_name: string | null } | null;
  /** #656: the name saved when the line was written; shown when the person was removed. */
  actor_name?: string | null;
}

export type WhoKind = "self" | "person" | "support" | "system";

/** Who did it: you, a named person, Satio support, or Satio itself (no person behind the line). */
export function auditWho(line: AuditLine, myId: string | null): { kind: WhoKind; name: string | null } {
  if (line.action.startsWith("support_session_") || line.changes?.by === "satio_support") return { kind: "support", name: null };
  if (myId && line.actor_id === myId) return { kind: "self", name: null };
  const name = line.users?.full_name || line.actor_name || null;
  if (!line.actor_id && !name) return { kind: "system", name: null };
  return { kind: "person", name };
}

/** Azerbaijani: "dəyişdi" → "dəyişdiniz" when the sentence is about you (the verb always ends the template). */
export function conjugateForYou(sentence: string): string {
  return sentence.replace(/([dt])([ıiuü])$/, (_m, c: string, v: string) => `${c}${v}n${v}z`);
}

export function auditTargetName(t: T, line: AuditLine): string {
  const label = readAuditDetails(line.changes).label ?? fallbackAuditLabel(line.entity, line.entity_id);
  return label ?? t("Admin.AuditFeed.unnamed");
}

export function auditSentence(t: T, locale: string, line: AuditLine, myId: string | null): string {
  const template = KNOWN.has(line.action)
    ? t(`Admin.AuditSentences.${line.action}` as MessageKey)
    : t("Admin.AuditSentences.fallback");
  const who = auditWho(line, myId);
  const whoText =
    who.kind === "self" ? t("Admin.AuditFeed.you")
    : who.kind === "support" ? t("Admin.AuditFeed.support")
    : who.kind === "system" ? t("Admin.AuditFeed.satio")
    : who.name || t("Admin.AuditFeed.unknown");
  const sentence = template.replace("{who}", whoText).replace("{target}", auditTargetName(t, line));
  return who.kind === "self" && locale === "az" ? conjugateForYou(sentence) : sentence;
}

const MONEY_KEYS = new Set([
  "price", "original_price", "cost_price", "amount", "fee", "total", "unit_cost", "refund_total", "cash_amount",
  "list_total", "sale_discount", "line_discount", "additional_costs",
]);
const AMOUNT_KEYS = ["amount", "cash_amount", "refund_total", "total", "fee"] as const;

/** One value in plain words; money as "139.00 AZN". */
export function auditPlainValue(t: T, key: string, value: unknown): string {
  if (MONEY_KEYS.has(key) && (typeof value === "number" || (typeof value === "string" && value.trim() !== ""))) {
    const money = formatAzn(value as number | string);
    if (money.endsWith("AZN")) return money;
  }
  return auditValue(t, key, value);
}

export interface AuditRowText { key: string; name: string; before?: string; after?: string; value?: string }

/** The detail rows, in plain words; rows whose value says nothing (empty) are left out. */
export function auditRowTexts(t: T, line: AuditLine): AuditRowText[] {
  return readAuditDetails(line.changes).rows.map((r: AuditChangeRow) => r.isChange
    ? { key: r.key, name: auditFieldLabel(t, r.key), before: auditPlainValue(t, r.key, r.before), after: auditPlainValue(t, r.key, r.after) }
    : { key: r.key, name: auditFieldLabel(t, r.key), value: auditPlainValue(t, r.key, r.value) })
    .filter((r) => (r.value ?? r.after) !== "—" || r.before !== undefined);
}

/** The one thing shown under the sentence: the first old → new, or the amount. Extra changes are counted. */
export function auditHighlight(t: T, line: AuditLine): { before?: string; after: string; more: number } | null {
  const rows = auditRowTexts(t, line);
  const changes = rows.filter((r) => r.before !== undefined);
  if (changes.length > 0) return { before: changes[0]!.before, after: changes[0]!.after!, more: changes.length - 1 };
  const amount = AMOUNT_KEYS.map((k) => rows.find((r) => r.key === k)).find(Boolean);
  return amount?.value ? { after: amount.value, more: 0 } : null;
}
