// ─── Date range presets ───────────────────────────────────────
export type DatePreset = "7d" | "30d" | "thisMonth" | "90d";

export interface DateRange {
  from: Date;
  to: Date;
  compareFrom: Date;
  compareTo: Date;
  /** Locale key of the range's heading, e.g. "Admin.Dashboard.presetLast7Label". */
  labelKey: string;
}

function trailingDayRange(
  now: Date,
  days: number,
  labelKey: string,
): DateRange {
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1), 0, 0, 0, 0);
  const compareFrom = new Date(from.getFullYear(), from.getMonth(), from.getDate() - days, 0, 0, 0, 0);
  const compareTo = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1, 23, 59, 59, 999);
  return { from, to, compareFrom, compareTo, labelKey };
}

export function getDateRange(preset: DatePreset, now: Date = new Date()): DateRange {
  switch (preset) {
    case "7d":
      return trailingDayRange(now, 7, "Admin.Dashboard.presetLast7Label");
    case "30d":
      return trailingDayRange(now, 30, "Admin.Dashboard.presetLast30Label");
    case "90d":
      return trailingDayRange(now, 90, "Admin.Dashboard.presetLast90Label");
    case "thisMonth":
    default: {
      const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      const from = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const compareFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const prevMonthLastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
      const compareEndDay = Math.min(now.getDate(), prevMonthLastDay);
      const compareTo = new Date(
        now.getFullYear(),
        now.getMonth() - 1,
        compareEndDay,
        23,
        59,
        59,
        999,
      );
      return { from, to, compareFrom, compareTo, labelKey: "Admin.Dashboard.presetMonthLabel" };
    }
  }
}
