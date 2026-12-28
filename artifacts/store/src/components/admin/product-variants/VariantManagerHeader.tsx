import { Plus, Layers, Printer, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { fetchBarcodeLabels } from "@/lib/barcode-api";
import type { PrintableLabelItem } from "../BarcodeLabelPrintDialog";

export function VariantManagerHeader({
  productId,
  editsVariants,
  canPrint,
  showAddForm,
  onToggleAdd,
  onPrint,
}: {
  productId: string;
  editsVariants: boolean;
  canPrint: boolean;
  showAddForm: boolean;
  onToggleAdd: () => void;
  onPrint: (items: PrintableLabelItem[]) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <Layers className="shrink-0 text-brand" size={20} />
        <div>
          <h2 className="font-semibold">{t("Admin.Variants.title")}</h2>
          <p className="text-xs text-muted-foreground">{t("Admin.Variants.subtitle")}</p>
        </div>
      </div>
      {editsVariants && (
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={async () => {
                const items = await fetchBarcodeLabels([productId]).catch(() => null);
                if (items) onPrint(items);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition"
            >
              <Printer size={14} /> {t("Admin.Barcode.printLabel")}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleAdd}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-brand text-sm hover:bg-primary/20 transition"
          >
            {showAddForm ? <X size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
            {showAddForm ? t("Admin.Common.cancel") : t("Admin.Variants.add")}
          </button>
        </div>
      )}
    </div>
  );
}
