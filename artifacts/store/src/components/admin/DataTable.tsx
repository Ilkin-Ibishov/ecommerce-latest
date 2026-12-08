import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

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
}

/**
 * Generic admin data table. Reproduces the shared table chrome used across the
 * admin list pages (OrdersPage, UsersPage): a bordered card wrapping a
 * horizontally scrollable table. Renders an error row with optional retry on
 * load failure, a loading row on initial load, dims prior rows while reloading,
 * and renders `empty` when !loading && !error && rows.length === 0.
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
}: DataTableProps<Row>) {
  const { t } = useI18n();
  const hasError = Boolean(error);
  const showInitialLoading = !hasError && loading && rows.length === 0;
  const showEmpty = !hasError && !loading && rows.length === 0;
  const errorMessage =
    typeof error === "string"
      ? error
      : error instanceof Error && error.message
        ? error.message
        : null;

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div
        className="overflow-x-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        {...(caption ? { tabIndex: 0, role: "region", "aria-label": caption } : {})}
      >
        <table className="admin-cards w-full md:min-w-[640px] text-sm" aria-busy={loading}>
          <thead>
            <tr className="border-b border-border text-muted-foreground">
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
                      isSortable ? "p-0 font-medium" : "px-4 py-3 font-medium",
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
                          "w-full min-h-[36px] px-4 py-3 inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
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
                          <ChevronsUpDown size={14} className="opacity-30" aria-hidden="true" />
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
          <tbody className={cn(loading && rows.length > 0 && "opacity-60 transition-opacity")}>
            {hasError ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center">
                  <div
                    role="alert"
                    className="inline-flex flex-col items-center gap-2 text-sm text-destructive"
                  >
                    <p className="font-medium">{t("Admin.Common.error")}</p>
                    {errorMessage && (
                      <p className="text-xs text-muted-foreground max-w-md">{errorMessage}</p>
                    )}
                    {onRetry && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="mt-1 px-3 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs font-medium hover:bg-muted transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {t("Admin.Common.retry")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : showInitialLoading ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-muted-foreground">
                  {t("Admin.Common.loading")}
                </td>
              </tr>
            ) : showEmpty ? (
              empty
            ) : (
              rows.map((row) => (
                <tr key={getRowKey(row)} className="border-b border-border/50 hover:bg-muted/20 transition">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      data-label={col.label ?? (typeof col.header === "string" ? col.header : undefined)}
                      className={cn(
                        "px-4 py-3",
                        col.align === "right" && "text-right",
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
    </div>
  );
}
