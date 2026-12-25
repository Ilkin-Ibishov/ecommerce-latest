import { X, DollarSign, Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

// ── Bulk action toolbar ────────────────────────────────────────────────────
export function BulkBar({ count, onFlag, onDelete, onStatus, onBulkPrice, onPrintLabels, onClear }: {
  count: number;
  onFlag: (field: string, value: boolean) => void;
  onDelete: () => void;
  /** #658: hide, archive or restore the ticked products. */
  onStatus?: (next: "active" | "hidden" | "archived") => void;
  onBulkPrice: () => void;
  onPrintLabels?: () => void;
  onClear: () => void;
}) {
  const { t } = useI18n();

  if (count === 0) return null;
  const Btn = ({ label, onClick, destructive, icon }: { label: string; onClick: () => void; destructive?: boolean; icon?: React.ReactNode }) => (
    <button onClick={onClick}
      className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${
        destructive ? "bg-red-500/20 text-red-400 hover:bg-red-500/30" : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
      }`}
    >
      {icon}{label}
    </button>
  );
  return (
    // Phone: one sideways-scrolling row of actions that stays under the top bar, so it shows whichever product is
    // ticked. The tint lies over a solid background because the list scrolls behind it.
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-primary/20 bg-background bg-linear-to-r from-primary/10 to-primary/10 px-4 py-2.5 text-sm max-md:sticky max-md:top-16 max-md:z-[15] max-md:px-3 max-md:py-2">
      <span className="font-medium text-brand">{t("Admin.Common.selected").replace("{count}", String(count))}</span>
      <div className="flex gap-1.5 max-md:order-last max-md:w-full max-md:overflow-x-auto max-md:[scrollbar-width:none] md:ml-2 md:flex-wrap">
        <Btn label={t("Admin.BulkBar.setFeatured")} onClick={() => onFlag("is_featured", true)} />
        <Btn label={t("Admin.BulkBar.unsetFeatured")} onClick={() => onFlag("is_featured", false)} />
        <Btn label={t("Admin.BulkBar.setOnSale")} onClick={() => onFlag("is_on_sale", true)} />
        <Btn label={t("Admin.BulkBar.unsetOnSale")} onClick={() => onFlag("is_on_sale", false)} />
        <Btn label={t("Admin.BulkBar.bulkPrice")} onClick={onBulkPrice} icon={<DollarSign size={12} />} />
        {onPrintLabels && (
          <Btn label={t("Admin.Barcode.printLabelsBulk")} onClick={onPrintLabels} icon={<Printer size={12} />} />
        )}
        {onStatus && (
          <>
            <Btn label={t("Admin.Products.status.hide")} onClick={() => onStatus("hidden")} />
            <Btn label={t("Admin.Products.status.archive")} onClick={() => onStatus("archived")} />
            <Btn label={t("Admin.Products.status.restore")} onClick={() => onStatus("active")} />
          </>
        )}
        <Btn label={t("Admin.Common.delete")} onClick={onDelete} destructive />
      </div>
      <button type="button" onClick={onClear} aria-label={t("Admin.Counter.clearSearch")} className="ml-auto inline-flex items-center justify-center text-muted-foreground hover:text-foreground max-md:min-w-10"><X size={14} aria-hidden="true" /></button>
    </div>
  );
}
