import { actionsInArea, isAuditArea } from "@/components/admin/audit-areas";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";
import { isQuickFilter, quickActions, type QuickFilter } from "@/pages/admin/audit/audit-feed";

/** #654: the "Kim nə etdi" filters, kept in the URL so a link (e.g. from the team page) opens the same view. */
export interface AuditFilters {
  actor: string;
  area: string;
  action: string;
  from: string;
  to: string;
  /** Redesign: a name or order number to look for, and one of the quick filters. */
  q: string;
  quick: QuickFilter | "";
}

export const EMPTY_FILTERS: AuditFilters = { actor: "", area: "", action: "", from: "", to: "", q: "", quick: "" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseAuditFilters(rawSearch: string): AuditFilters {
  const p = new URLSearchParams(rawSearch);
  const actor = p.get("actor") ?? "";
  const area = p.get("area") ?? "";
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";
  const quick = p.get("quick") ?? "";
  return {
    actor: UUID.test(actor) ? actor : "",
    area: isAuditArea(area) ? area : "",
    action: p.get("action") ?? "",
    from: DATE.test(from) ? from : "",
    to: DATE.test(to) ? to : "",
    q: (p.get("q") ?? "").trim().slice(0, 80),
    quick: isQuickFilter(quick) ? quick : "",
  };
}

export function buildAuditHref(f: Partial<AuditFilters> & { page?: number }): string {
  const p = new URLSearchParams();
  if (f.page && f.page > 1) p.set("page", String(f.page));
  for (const key of ["actor", "area", "action", "from", "to", "q", "quick"] as const) if (f[key]) p.set(key, f[key]!);
  const qs = p.toString();
  return `/admin/audit${qs ? `?${qs}` : ""}`;
}

/** The actions the query keeps: one action, a quick filter (within the topic), the actions of a topic, or all (null). */
export function actionsFilter(f: Pick<AuditFilters, "action" | "area"> & { quick?: QuickFilter | "" }): string[] | null {
  if (f.action) return [f.action];
  if (f.quick) {
    const inArea = new Set(f.area ? actionsInArea(f.area) : KNOWN_AUDIT_ACTIONS);
    return quickActions(f.quick, KNOWN_AUDIT_ACTIONS).filter((a) => inArea.has(a));
  }
  if (f.area) return actionsInArea(f.area);
  return null;
}

export type Preset = "today" | "yesterday" | "days7" | "days30" | "month";
export const PRESETS: readonly Preset[] = ["today", "yesterday", "days7", "days30", "month"];

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** From and to dates (local days, both included) of a period button. */
export function presetRange(preset: Preset, now = new Date()): { from: string; to: string } {
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  switch (preset) {
    case "today": return { from: ymd(now), to: ymd(now) };
    case "yesterday": return { from: ymd(day(-1)), to: ymd(day(-1)) };
    case "days7": return { from: ymd(day(-6)), to: ymd(now) };
    case "days30": return { from: ymd(day(-29)), to: ymd(now) };
    case "month": return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
  }
}

/** Convert a YYYY-MM-DD date input to the local start-of-day (00:00:00.000) ISO timestamp. */
export function toLocalStartOfDayIso(dateStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0).toISOString();
}

/** Convert a YYYY-MM-DD date input to the local end-of-day (23:59:59.999) ISO timestamp. */
export function toLocalEndOfDayIso(dateStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).toISOString();
}
