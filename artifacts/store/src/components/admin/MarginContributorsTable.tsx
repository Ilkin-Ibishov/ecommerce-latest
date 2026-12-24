import { useEffect, useId, useMemo, useState } from "react";
import { formatAzn } from "@/lib/format-money";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { MobileRows } from "./MobileRows";
import { marginMobileRow } from "./margin-rows";

export interface MarginContributor {
  variant_id: string;
  sku: string | null;
  product_id?: string;
  product_title: string;
  category_id?: string | null;
  category_name: string | null;
  units_sold: number;
  revenue: number;
  cogs: number;
  gross_margin: number;
  margin_percent: number;
  unpriced_units_out?: number;
}

type SortKey = "product_title" | "units_sold" | "revenue" | "cogs" | "gross_margin" | "margin_percent";

interface MarginContributorsTableProps {
  title: string;
  contributors: MarginContributor[];
  sortable?: boolean;
  pageSize?: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function MarginContributorsTable({
  title,
  contributors,
  sortable = false,
  pageSize,
}: MarginContributorsTableProps) {
  const { t } = useI18n();
  const captionId = useId();
  const phone = usePhoneLayout();
  const [sortKey, setSortKey] = useState<SortKey>("gross_margin");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [contributors]);

  const sortedRows = useMemo(() => {
    if (!sortable) return contributors;
    const factor = sortDir === "asc" ? 1 : -1;
    return [...contributors].sort((a, b) => {
      if (sortKey === "product_title") {
        return factor * collator.compare(a.product_title, b.product_title);
      }
      return factor * (Number(a[sortKey]) - Number(b[sortKey]));
    });
  }, [contributors, sortable, sortKey, sortDir]);

  const totalPages = pageSize && pageSize > 0 ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const clampedPage = Math.min(page, totalPages);
  const visibleRows =
    pageSize && pageSize > 0
      ? sortedRows.slice((clampedPage - 1) * pageSize, clampedPage * pageSize)
      : sortedRows;

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "product_title" ? "asc" : "desc");
    }
    setPage(1);
  };

  const renderHeader = (key: SortKey, label: string, align: "left" | "right" = "right") => {
    if (!sortable) {
      return (
        <th scope="col" className={`px-3 py-2 ${align === "right" ? "text-right" : "text-left"}`}>
          {label}
        </th>
      );
    }
    const active = sortKey === key;
    return (
      <th
        scope="col"
        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
        className={`p-0 ${align === "right" ? "text-right" : "text-left"}`}
      >
        <button
          type="button"
          aria-description={t("Admin.Common.sortable")}
          onClick={() => handleSort(key)}
          className={`inline-flex w-full min-h-[24px] items-center gap-1 px-3 py-2 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
            align === "right" ? "justify-end" : "justify-start"
          }`}
        >
          <span>{label}</span>
          {active ? (
            sortDir === "asc" ? (
              <ChevronUp size={12} aria-hidden="true" />
            ) : (
              <ChevronDown size={12} aria-hidden="true" />
            )
          ) : (
            <ChevronsUpDown size={12} className="opacity-40" aria-hidden="true" />
          )}
        </button>
      </th>
    );
  };

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 id={captionId} className="font-semibold text-sm text-foreground">{title}</h3>
        <span className="text-xs text-muted-foreground">{contributors.length}</span>
      </div>

      {contributors.length === 0 ? (
        <p className="text-xs text-muted-foreground py-4 text-center">{t("Admin.Margins.empty")}</p>
      ) : (
        <>
          {phone ? (
            <MobileRows rows={visibleRows} getRowKey={(c) => c.variant_id} label={title}
              render={(c) => marginMobileRow(t, c.product_title, c)} />
          ) : (
          <div className="admin-scroll-x overflow-x-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" role="region" aria-labelledby={captionId} tabIndex={0}>
            <table className="w-full min-w-[640px] text-left text-xs">
              <caption className="sr-only">{title}</caption>
              <thead className="bg-muted/30 border-b border-border text-muted-foreground">
                <tr>
                  {renderHeader("product_title", t("Admin.Margins.product"), "left")}
                  <th scope="col" className="px-3 py-2">{t("Admin.Margins.sku")}</th>
                  <th scope="col" className="px-3 py-2">{t("Admin.Margins.category")}</th>
                  {renderHeader("units_sold", t("Admin.Margins.unitsSold"))}
                  {renderHeader("revenue", t("Admin.Margins.revenue"))}
                  {renderHeader("cogs", t("Admin.Margins.cogs"))}
                  {renderHeader("gross_margin", t("Admin.Margins.margin"))}
                  {renderHeader("margin_percent", t("Admin.Margins.marginPercent"))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular">
                {visibleRows.map((c) => {
                  const pos = c.gross_margin >= 0;
                  return (
                    <tr key={c.variant_id} className="hover:bg-muted/20 transition">
                      <td title={c.product_title} className="px-3 py-2 font-sans font-medium text-foreground max-w-[132px] truncate sm:max-w-[180px]">
                        {c.product_title}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{c.sku ?? "—"}</td>
                      <td className="px-3 py-2 font-sans text-muted-foreground">{c.category_name ?? "—"}</td>
                      <td className="px-3 py-2 text-right text-foreground">{c.units_sold}</td>
                      <td className="px-3 py-2 text-right text-foreground">{formatAzn(c.revenue)}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{formatAzn(c.cogs)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${
                        pos ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                      }`}>
                        {formatAzn(c.gross_margin)}
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold ${
                        pos ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                      }`}>
                        {Number(c.cogs) <= 0 && Number(c.revenue) > 0 ? (
                          <span title={t("Admin.Margins.costMissing")} className="text-muted-foreground">—</span>
                        ) : (
                          `${Number(c.margin_percent).toFixed(1)}%`
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
              <button
                type="button"
                disabled={clampedPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-md border border-border hover:bg-muted disabled:opacity-40"
              >
                {t("Admin.Common.prev")}
              </button>
              <span className="text-muted-foreground">
                {t("Admin.Common.pageOf")
                  .replace("{page}", String(clampedPage))
                  .replace("{total}", String(totalPages))}
              </span>
              <button
                type="button"
                disabled={clampedPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-md border border-border hover:bg-muted disabled:opacity-40"
              >
                {t("Admin.Common.next")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
