import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export interface BreakdownRow {
  key: string;
  label: string;
  value: number;
  display: string;
}

/**
 * A short ranked list with a thin ink bar under each label (orders by status, sales by category).
 * Calm on purpose: one colour, numbers on the right, bars grow in from the left.
 */
export function BreakdownBars({ title, rows, empty }: { title: string; rows: BreakdownRow[]; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {rows.length === 0 || max <= 0 ? (
        <p className="py-6 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r, i) => (
            <li key={r.key} className="flex flex-col gap-1.5">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-text-2">{r.label}</span>
                <span className="shrink-0 font-medium text-ink tabular-nums">{r.display}</span>
              </span>
              <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-secondary">
                <span
                  style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, "--i": i } as CSSProperties}
                  className={cn("admin-bar-x block h-full rounded-full", i === 0 ? "bg-foreground" : "bg-foreground/55")}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
