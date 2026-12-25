import { isAuditDeleteAction } from "@/components/admin/audit-details";
import type { AuditLine } from "@/components/admin/audit-sentence";

/**
 * "Kim nə etdi" feed: lines grouped by day, and the same person repeating the same action within 10 minutes
 * folded into one entry (owner decision, 2026-12-24: "12 mal əlavə etdi" instead of 12 lines).
 */
export const GROUP_GAP_MS = 10 * 60 * 1000;

export interface AuditGroup { key: string; lines: AuditLine[] }
export interface AuditDay { key: string; date: Date; groups: AuditGroup[] }

const actorKey = (l: AuditLine) => l.actor_id ?? l.actor_name ?? "";

/** Folds runs of the same action by the same person, each line at most 10 minutes from the one before. */
export function groupAuditLines(lines: readonly AuditLine[]): AuditGroup[] {
  const groups: AuditGroup[] = [];
  for (const line of lines) {
    const last = groups[groups.length - 1];
    const prev = last?.lines[last.lines.length - 1];
    const close = prev && Math.abs(Date.parse(prev.created_at) - Date.parse(line.created_at)) <= GROUP_GAP_MS;
    if (last && prev && close && prev.action === line.action && actorKey(prev) === actorKey(line) && !isAuditDeleteAction(line.action)) {
      last.lines.push(line);
    } else {
      groups.push({ key: line.id, lines: [line] });
    }
  }
  return groups;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Groups by local day, newest first (the lines come newest first). */
export function splitByDay(groups: readonly AuditGroup[]): AuditDay[] {
  const days: AuditDay[] = [];
  for (const g of groups) {
    const date = new Date(g.lines[0]!.created_at);
    const key = dayKey(date);
    const last = days[days.length - 1];
    if (last?.key === key) last.groups.push(g);
    else days.push({ key, date, groups: [g] });
  }
  return days;
}

/** "today", "yesterday" or null (then the page prints the date). */
export function relativeDay(date: Date, now = new Date()): "today" | "yesterday" | null {
  const k = dayKey(date);
  if (k === dayKey(now)) return "today";
  if (k === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "yesterday";
  return null;
}

export type QuickFilter = "deleted" | "moneyOut" | "discounts" | "refused";
export const QUICK_FILTERS: readonly QuickFilter[] = ["deleted", "moneyOut", "discounts", "refused"];

/** The actions behind each quick filter; known actions only, so a typo never widens a filter. */
export function quickActions(quick: QuickFilter, known: readonly string[]): string[] {
  switch (quick) {
    case "deleted": return known.filter((a) => isAuditDeleteAction(a) || a.startsWith("remove_"));
    case "moneyOut": return known.filter((a) => [
      "cash_owner_take_out", "record_expense", "bank_transfer_out", "cash_deposit_refund", "counter_debt_write_off",
      "write_off_courier_debt", "waive_courier_owed", "void_order_transfer",
    ].includes(a));
    case "discounts": return known.filter((a) => a === "discounted_counter_sale");
    case "refused": return known.filter((a) => a === "auth_denied" || a.startsWith("reject_"));
  }
}

export function isQuickFilter(v: string): v is QuickFilter {
  return (QUICK_FILTERS as readonly string[]).includes(v);
}

/** The open Satio support visit, if the newest support line started one that has not ended or expired. */
export function openSupportUntil(lines: readonly AuditLine[], now = Date.now()): Date | null {
  const newest = lines.find((l) => l.action === "support_session_started" || l.action === "support_session_ended");
  if (!newest || newest.action !== "support_session_started") return null;
  const raw = newest.changes?.expires_at;
  const until = typeof raw === "string" ? new Date(raw) : null;
  return until && !Number.isNaN(until.getTime()) && until.getTime() > now ? until : null;
}
