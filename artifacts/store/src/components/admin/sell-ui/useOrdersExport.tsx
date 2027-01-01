import { useState } from "react";
import { Download } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";

import { dButtonVariants } from "@/components/ui/button";
/** The owner's CSV export of the orders list, for the filters in the URL (status, search, dates). */
export function useOrdersExport({ status, q, fromIso, toIso }: { status: string; q: string; fromIso?: string; toIso?: string }) {
  const { t } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const run = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const ps = new URLSearchParams();
      if (status) ps.set("status", status);
      if (q) ps.set("q", q);
      if (fromIso) ps.set("from", fromIso);
      if (toIso) ps.set("to", toIso);
      const res = await adminFetch(`${apiUrl("/admin/orders/export")}?${ps.toString()}`);
      if (!res.ok) {
        setExportError(t("Admin.Orders.exportFailed"));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(t("Admin.Orders.exportFailed"));
    } finally {
      setExporting(false);
    }
  };

  const button = (
    <button type="button" disabled={exporting} onClick={() => void run()} className={dButtonVariants({ variant: "outline" })}>
      <Download size={15} aria-hidden="true" /> {t("Admin.Orders.exportCsv")}
    </button>
  );
  const error = exportError ? <Notice tone="danger">{exportError}</Notice> : null;
  return { button, error, run, exporting };
}
