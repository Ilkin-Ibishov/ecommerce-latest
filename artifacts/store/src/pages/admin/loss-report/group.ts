import type { LossReportRow } from "@workspace/api-client-react";

const SHOP_UTC_OFFSET_MINUTES = 240; // Asia/Baku (UTC+4, no daylight saving), as the API's bakuWeek
const DAY_MS = 86_400_000;

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** This week in Baku, Monday to Sunday (G-S4-6): the report's default period, the same as the API's. */
export function bakuWeek(nowMs: number): { from: string; to: string } {
  const bakuMidnight = Math.floor((nowMs + SHOP_UTC_OFFSET_MINUTES * 60_000) / DAY_MS) * DAY_MS;
  const weekday = (new Date(bakuMidnight).getUTCDay() + 6) % 7; // Monday = 0
  const monday = bakuMidnight - weekday * DAY_MS;
  return { from: isoDay(monday), to: isoDay(monday + 6 * DAY_MS) };
}

/** Courier items sit on one "courier" row until S10 puts a courier on the order (G-S4-6). */
export const COURIER_GROUP = "courier";
/** A movement with no actor (older data) goes on an "unknown staff member" row. */
export const UNKNOWN_GROUP = "unknown";

export interface LossLine {
  kind: LossReportRow["kind"];
  reason: string | null;
  units: number;
  value: number;
}

export interface LossGroup {
  /** The staff member's id, COURIER_GROUP or UNKNOWN_GROUP. */
  key: string;
  name: string | null;
  lines: LossLine[];
}

const KIND_ORDER: ReadonlyArray<LossReportRow["kind"]> = [
  "till_correction",
  "stocktake_down",
  "stocktake_up",
  "write_off",
  "void",
  "courier_not_returned",
  "courier_waived",
];

function byKindThenReason(a: LossLine, b: LossLine): number {
  const k = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
  if (k !== 0) return k;
  return (a.reason ?? "").localeCompare(b.reason ?? "");
}

function groupKey(row: LossReportRow): string {
  if (row.kind === "courier_not_returned" || row.kind === "courier_waived") return COURIER_GROUP;
  return row.actor_id ?? UNKNOWN_GROUP;
}

/**
 * One group per staff member (by name), then the unknown row, then the courier row. Each group lists its kinds in
 * a fixed order; write-offs keep one line per reason.
 */
export function groupLossRows(rows: ReadonlyArray<LossReportRow>): LossGroup[] {
  const groups = new Map<string, LossGroup>();
  for (const row of rows) {
    const key = groupKey(row);
    let group = groups.get(key);
    if (!group) {
      group = { key, name: row.actor_name ?? null, lines: [] };
      groups.set(key, group);
    }
    group.lines.push({ kind: row.kind, reason: row.reason ?? null, units: Number(row.units), value: Number(row.value) });
  }
  const rank = (g: LossGroup) => (g.key === COURIER_GROUP ? 2 : g.key === UNKNOWN_GROUP ? 1 : 0);
  return [...groups.values()]
    .map((g) => ({ ...g, lines: [...g.lines].sort(byKindThenReason) }))
    .sort((a, b) => rank(a) - rank(b) || (a.name ?? "").localeCompare(b.name ?? ""));
}

/**
 * The period's totals per kind (write-offs per reason). Kinds are not added together: a count that found more is a
 * gain, and a waived courier debt is the same goods as the earlier "not returned" line.
 */
export function totalsByKind(rows: ReadonlyArray<LossReportRow>): LossLine[] {
  const totals = new Map<string, LossLine>();
  for (const row of rows) {
    const reason = row.kind === "write_off" ? (row.reason ?? null) : null;
    const key = `${row.kind}|${reason ?? ""}`;
    const line = totals.get(key) ?? { kind: row.kind, reason, units: 0, value: 0 };
    line.units += Number(row.units);
    line.value = Math.round((line.value + Number(row.value)) * 100) / 100;
    totals.set(key, line);
  }
  return [...totals.values()].sort(byKindThenReason);
}
