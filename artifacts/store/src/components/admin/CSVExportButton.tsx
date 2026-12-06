import { Download } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

export interface CSVColumn<T> {
  key: keyof T | ((row: T) => string | number);
  header: string;
}

interface CSVExportButtonProps<T> {
  data: T[];
  columns: CSVColumn<T>[];
  filename: string;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
export const UTF8_BOM = "\uFEFF";

export function escapeCSV(value: string): string {
  const safe = FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCSVContent<T>(data: T[], columns: CSVColumn<T>[]): string {
  const header = columns.map((c) => escapeCSV(c.header)).join(",");
  const rows = data.map((row) =>
    columns
      .map((col) => {
        const val = typeof col.key === "function" ? col.key(row) : row[col.key];
        return escapeCSV(String(val ?? ""));
      })
      .join(","),
  );
  return UTF8_BOM + [header, ...rows].join("\n");
}

function formatLocalDate(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function CSVExportButton<T>({ data, columns, filename }: CSVExportButtonProps<T>) {
  const { t } = useI18n();
  const exportCSV = () => {
    if (data.length === 0) return;
    const csv = buildCSVContent(data, columns);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}-${formatLocalDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <button
      type="button"
      onClick={exportCSV}
      disabled={data.length === 0}
      className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <Download size={14} aria-hidden="true" /> {t("Admin.Common.export")}
    </button>
  );
}
