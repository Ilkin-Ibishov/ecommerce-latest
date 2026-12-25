import { bakuToday } from "./money-api";

// Qazanc (Pul v2, docs/design-notes/pul-v2.md, canvas P4/P4a/P6): the periods the owner picks and the period each is
// compared with. A period that starts on the 1st compares with the same days of the month before (a whole month with
// the whole month before); any other period with the same number of days just before it.
export interface Period { from: string; to: string }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const addDays = (day: string, n: number) => { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based
export const periodDays = (p: Period) => Math.round((utc(p.to).getTime() - utc(p.from).getTime()) / 86_400_000) + 1;

export function comparePeriod(p: Period): Period {
  const [fy, fm, fd] = p.from.split("-").map(Number);
  const [ty, tm, td] = p.to.split("-").map(Number);
  if (fd === 1 && fy === ty && fm === tm) {
    const py = fm === 1 ? fy - 1 : fy;
    const pm = fm === 1 ? 12 : fm - 1;
    const prevLast = lastOfMonth(py, pm);
    const day = td === lastOfMonth(ty, tm) ? prevLast : Math.min(td, prevLast);
    const ym = `${py}-${String(pm).padStart(2, "0")}`;
    return { from: `${ym}-01`, to: `${ym}-${String(day).padStart(2, "0")}` };
  }
  const n = periodDays(p);
  return { from: addDays(p.from, -n), to: addDays(p.from, -1) };
}

export type QuickPeriod = "today" | "days7" | "month" | "yesterday" | "lastWeek" | "lastMonth" | "days30" | "months3" | "year";

/** The quick picks, in Baku days. A week runs Monday to Sunday. */
export function quickPeriod(kind: QuickPeriod, now: Date = new Date()): Period {
  const today = bakuToday(now);
  const [y, m] = today.split("-").map(Number);
  switch (kind) {
    case "today": return { from: today, to: today };
    case "yesterday": { const d = addDays(today, -1); return { from: d, to: d }; }
    case "days7": return { from: addDays(today, -6), to: today };
    case "days30": return { from: addDays(today, -29), to: today };
    case "month": return { from: `${today.slice(0, 8)}01`, to: today };
    case "lastMonth": {
      const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1;
      const ym = `${py}-${String(pm).padStart(2, "0")}`;
      return { from: `${ym}-01`, to: `${ym}-${lastOfMonth(py, pm)}` };
    }
    case "months3": { const d = utc(`${today.slice(0, 8)}01`); d.setUTCMonth(d.getUTCMonth() - 2); return { from: iso(d), to: today }; }
    case "year": return { from: `${y}-01-01`, to: today };
    case "lastWeek": {
      const dow = (utc(today).getUTCDay() + 6) % 7; // Monday 0
      const monday = addDays(today, -dow - 7);
      return { from: monday, to: addDays(monday, 6) };
    }
  }
}

/** Whole-percent change, or null when there is nothing to compare with. */
export function pctChange(now: number, before: number): number | null {
  if (!Number.isFinite(before) || before === 0) return null;
  return Math.round(((now - before) / Math.abs(before)) * 100);
}
