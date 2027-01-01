import { Fragment, lazy, Suspense, type ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import type { RowAction } from "./RowActionsSheet";

// Loaded only when a row has steps: the sheet brings Radix Dialog, which lists without steps (orders) don't need.
const RowActionsSheet = lazy(() => import("./RowActionsSheet").then((m) => ({ default: m.RowActionsSheet })));

/** One row as a phone shows it: what it is and its amount on line one, the rest small on line two. */
export interface MobileRow {
  title: ReactNode;
  amount?: ReactNode;
  /** Small grey facts under the title, joined with " · "; empty ones are dropped. */
  meta?: ReactNode[];
  /** A block under the grey line, such as a list of notes. */
  detail?: ReactNode;
  /** A control before the text, such as a checkbox. */
  lead?: ReactNode;
  /** A short mark under the amount, such as a badge. */
  aside?: ReactNode;
  /** Buttons or controls under the row. */
  footer?: ReactNode;
  /** A reversed row: dimmed, amount struck through. */
  struck?: boolean;
  /** #943 A1: the whole row opens this page (a 44 px+ target), so the title needs no link of its own. */
  href?: string;
  /** #943 A1: the whole row runs this instead, for an item that opens in a dialog (edit a coupon, pay a deposit). */
  onOpen?: () => void;
  /** #943 A1: rarer steps behind a "⋯" button; `actionsTitle` heads the sheet (the row's name as text). */
  actions?: RowAction[];
  actionsTitle?: string;
}

// Controls in a row that opens a page stay above the row's stretched link. Lift the controls, not their box,
// so the empty space around them still opens the row.
const STRETCH = "text-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-[10px] focus-visible:after:ring-2 focus-visible:after:ring-ring";
const LIFT = "[&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10 [&_input]:relative [&_input]:z-10 [&_label]:relative [&_label]:z-10";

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
          <li key={getRowKey(row)} className={cn("py-3", (r.href || r.onOpen) && "relative transition-colors duration-[120ms] hover:bg-muted/60", r.struck && "opacity-60")}>
            <div className="flex items-start gap-3">
              {r.lead && <div className={cn("pt-0.5", LIFT)}>{r.lead}</div>}
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium text-ink">
                  {r.href ? (
                    <Link href={r.href} className={STRETCH}>{r.title}</Link>
                  ) : r.onOpen ? (
                    <button type="button" onClick={r.onOpen} className={cn(STRETCH, "text-left")}>{r.title}</button>
                  ) : r.title}
                </p>
                {meta.length > 0 && (
                  <p className={cn("mt-0.5 break-words text-[13px] leading-snug text-muted-foreground", LIFT)}>
                    {meta.map((m, i) => <Fragment key={i}>{i > 0 && " · "}{m}</Fragment>)}
                  </p>
                )}
                {r.detail && <div className={cn("mt-1", LIFT)}>{r.detail}</div>}
              </div>
              {(r.amount !== undefined || r.aside) && (
                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  {r.amount !== undefined && (
                    <span className={cn("text-sm font-semibold tabular-nums text-ink", r.struck && "line-through")}>{r.amount}</span>
                  )}
                  {r.aside}
                </div>
              )}
              {r.actions && r.actions.length > 0 && (
                <Suspense fallback={<span className="size-11 shrink-0" aria-hidden="true" />}>
                  <RowActionsSheet title={r.actionsTitle ?? (typeof r.title === "string" ? r.title : "")} actions={r.actions} className="relative z-10 -my-1.5 -mr-2" />
                </Suspense>
              )}
            </div>
            {r.footer && <div className={cn("mt-2 flex flex-wrap items-center justify-end gap-2", LIFT)}>{r.footer}</div>}
          </li>
        );
      })}
    </ul>
  );
}
