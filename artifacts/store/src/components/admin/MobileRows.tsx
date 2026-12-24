import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One row as a phone shows it: what it is and its amount on line one, the rest small on line two. */
export interface MobileRow {
  title: ReactNode;
  amount?: ReactNode;
  /** Small grey facts under the title, joined with " · "; empty ones are dropped. */
  meta?: ReactNode[];
  /** A control before the text, such as a checkbox. */
  lead?: ReactNode;
  /** A short mark under the amount, such as a badge. */
  aside?: ReactNode;
  /** Buttons or controls under the row. */
  footer?: ReactNode;
  /** A reversed row: dimmed, amount struck through. */
  struck?: boolean;
}

// Pul audit 2026-12-24: on phones a money list reads as two short lines per row instead of a label/value card
// with every column, so a page of movements fits on one screen. Callers show it on phones (usePhoneLayout) and keep
// their table on wide screens; a short list in a narrow panel can use it on every screen.
export function MobileRows<Row>({ rows, getRowKey, render, label, className }: {
  rows: Row[];
  getRowKey: (row: Row) => string;
  render: (row: Row) => MobileRow;
  label?: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={cn("divide-y divide-border border-t border-border", className)}>
      {rows.map((row) => {
        const r = render(row);
        const meta = (r.meta ?? []).filter((m) => m !== null && m !== undefined && m !== false && m !== "");
        return (
          <li key={getRowKey(row)} className={cn("py-3", r.struck && "opacity-60")}>
            <div className="flex items-start gap-3">
              {r.lead && <div className="pt-0.5">{r.lead}</div>}
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium text-ink">{r.title}</p>
                {meta.length > 0 && (
                  <p className="mt-0.5 break-words text-[13px] leading-snug text-muted-foreground">
                    {meta.map((m, i) => <Fragment key={i}>{i > 0 && " · "}{m}</Fragment>)}
                  </p>
                )}
              </div>
              {(r.amount !== undefined || r.aside) && (
                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  {r.amount !== undefined && (
                    <span className={cn("text-sm font-semibold tabular-nums text-ink", r.struck && "line-through")}>{r.amount}</span>
                  )}
                  {r.aside}
                </div>
              )}
            </div>
            {r.footer && <div className="mt-2 flex flex-wrap items-center justify-end gap-2">{r.footer}</div>}
          </li>
        );
      })}
    </ul>
  );
}
