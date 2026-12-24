import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Skeleton } from "@/components/ui/skeleton";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { MobileRows, type MobileRow } from "./MobileRows";

export interface Column<Row> {
  key: string;
  header: ReactNode;
  /** Label shown beside the value when rows render as cards on phones; defaults to `header` when it is a string. */
  label?: string;
  cell: (row: Row) => ReactNode;
  align?: "left" | "right";
  className?: string;
  /** Enables interactive sort header button for this column. */
  sortable?: boolean;
  /** Optional sort key passed to `onSort`; defaults to `column.key`. */
  sortKey?: string;
}

export interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  loading: boolean;
  /** Rendered inside <tbody> when !loading && !error && rows.length === 0 (e.g. <TableEmptyState/>). */
  empty: ReactNode;
  getRowKey: (row: Row) => string;
  /** Optional load error from useAdminList(). When present, renders an error row instead of empty state. */
  error?: Error | string | null;
  /** Optional retry callback (e.g. useAdminList().refetch) rendered as a button in the error row. */
  onRetry?: () => void;
  /** Active sort key when using sortable columns. */
  sortKey?: string | null;
  /** Active sort direction when using sortable columns. */
  sortDir?: "asc" | "desc";
  /** Callback invoked when a sortable column header button is activated. */
  onSort?: (key: string, dir: "asc" | "desc") => void;
  /** Optional accessible label for the scrollable table region. */
  caption?: string;
  /** Phones: rows as two short lines (MobileRows) instead of label/value cards. */
  mobileRow?: (row: Row) => MobileRow;
}

/**
 * Generic admin data table in design D: no card, 1 px row lines, 48 px rows, a small ink
 * header that stays on top while the table scrolls, grey hover. On phones rows turn into cards
 * (.admin-cards). Renders an error row with optional retry on load failure, skeleton rows on
 * initial load (after 300 ms), dims prior rows while reloading, and renders `empty` when
 * !loading && !error && rows.length === 0.
 */
export function DataTable<Row>({
  columns,
  rows,
  loading,
  empty,
  getRowKey,
  error,
  onRetry,
  sortKey = null,
  sortDir = "asc",
  onSort,
  caption,
  mobileRow,
}: DataTableProps<Row>) {
  const { t } = useI18n();
  const hasError = Boolean(error);
  const showInitialLoading = !hasError && loading && rows.length === 0;
  const showEmpty = !hasError && !loading && rows.length === 0;
  const showSkeleton = useDelayedFlag(showInitialLoading);
  const errorMessage =
    typeof error === "string"
      ? error
      : error instanceof Error && error.message
        ? error.message
        : null;
  const phone = usePhoneLayout();
  const phoneRows = phone && mobileRow && !hasError && rows.length > 0 ? mobileRow : null;

  return (
    <div className={cn(!phoneRows && "border-t border-border")}>
      {phoneRows ? (
        <MobileRows rows={rows} getRowKey={getRowKey} render={phoneRows} label={caption} className={cn(loading && "opacity-60")} />
      ) : (
        <div
          // md+: a height limit makes this box the vertical scroller too, so the sticky header works.
          className="overflow-x-auto md:max-h-[75dvh] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          {...(caption ? { tabIndex: 0, role: "region", "aria-label": caption } : {})}
        >
          <table className="admin-cards w-full md:min-w-[640px] text-sm" aria-busy={loading}>
            <thead>
              <tr className="border-b border-border text-ink">
                {columns.map((col) => {
                  const colSortKey = col.sortKey ?? col.key;
                  const isSortable = Boolean(col.sortable && onSort);
                  const isActiveSort = isSortable && sortKey === colSortKey;
                  const nextDir: "asc" | "desc" =
                    isActiveSort && sortDir === "asc" ? "desc" : "asc";

                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={
                        isActiveSort
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                      className={cn(
                        "sticky top-0 z-[1] bg-background text-xs font-semibold whitespace-nowrap",
                        isSortable ? "p-0" : "h-11 px-3",
                        col.align === "right" ? "text-right" : "text-left",
                        col.className,
                      )}
                    >
                      {isSortable ? (
                        <button
                          type="button"
                          aria-description={t("Admin.Common.sortable")}
                          onClick={() => onSort?.(colSortKey, nextDir)}
                          className={cn(
                            "inline-flex h-11 w-full items-center gap-1 px-3 font-semibold text-ink transition-colors duration-(--d-touch) hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            col.align === "right" ? "justify-end" : "justify-start",
                          )}
                        >
                          <span>{col.header}</span>
                          {isActiveSort ? (
                            sortDir === "asc" ? (
                              <ChevronUp size={14} aria-hidden="true" />
                            ) : (
                              <ChevronDown size={14} aria-hidden="true" />
                            )
                          ) : (
                            <ChevronsUpDown size={14} className="text-subtle" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className={cn("transition-opacity duration-(--d-change)", loading && rows.length > 0 && "opacity-60")}>
              {hasError ? (
                <tr>
                  <td colSpan={columns.length} className="px-4 py-10 text-center">
                    <div
                      role="alert"
                      className="d-fade inline-flex flex-col items-center gap-1.5 text-sm"
                    >
                      <p className="font-semibold text-destructive">{t("Admin.Common.error")}</p>
                      {errorMessage && (
                        <p className="max-w-md text-[13px] text-muted-foreground">{errorMessage}</p>
                      )}
                      {onRetry && (
                        <button
                          type="button"
                          onClick={onRetry}
                          className="d-press mt-2 h-10 rounded-[10px] bg-foreground px-4 text-sm font-medium text-background hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                          {t("Admin.Common.retry")}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : showInitialLoading ? (
                <>
                  <tr>
                    <td colSpan={columns.length} className="p-0">
                      <span className="sr-only">{t("Admin.Common.loading")}</span>
                    </td>
                  </tr>
                  {showSkeleton && [0, 1, 2, 3, 4].map((i) => (
                    <tr key={i} aria-hidden="true" className="border-b border-border">
                      <td colSpan={columns.length} className="h-12 px-3 py-3">
                        <Skeleton className="h-4 rounded-md" style={{ width: `${88 - i * 9}%` }} />
                      </td>
                    </tr>
                  ))}
                </>
              ) : showEmpty ? (
                empty
              ) : (
                rows.map((row) => (
                  <tr key={getRowKey(row)} className="border-b border-border transition-colors duration-(--d-touch) hover:bg-muted">
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        data-label={col.label ?? (typeof col.header === "string" ? col.header : undefined)}
                        className={cn(
                          "h-12 px-3 py-2.5 text-ink",
                          col.align === "right" && "text-right tabular-nums",
                          col.className,
                        )}
                      >
                        {col.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
