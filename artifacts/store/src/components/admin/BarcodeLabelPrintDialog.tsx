import { useEffect, useMemo, useState } from "react";
import { Printer, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { generateVariantBarcode } from "@/lib/barcode-api";
import { useI18n } from "@/lib/i18n/context";
import { ThermalLabelCard } from "./ThermalLabelCard";
import { ThermalLabelPrintSheet } from "./ThermalLabelPrintSheet";

export interface PrintableLabelItem {
  product_id: string;
  variant_id: string;
  title: string;
  variant_label?: string | null;
  sku?: string | null;
  barcode: string | null;
  price: number;
  on_hand?: number;
}

type LabelSize = "40x30" | "58x40";

export function BarcodeLabelPrintDialog({
  open,
  onOpenChange,
  items: initialItems,
  onBarcodeGenerated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: PrintableLabelItem[];
  onBarcodeGenerated?: (variantId: string, barcode: string) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<PrintableLabelItem[]>(initialItems);
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [size, setSize] = useState<LabelSize>("58x40");
  const [showPrice, setShowPrice] = useState(true);
  const [showSku, setShowSku] = useState(false);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setItems(initialItems);
    setGenError(null);
    setCopies(Object.fromEntries(initialItems.map((i) => [i.variant_id, 1])));
  }, [open, initialItems]);

  const handleGenerateMissing = async (item: PrintableLabelItem) => {
    setGeneratingId(item.variant_id);
    setGenError(null);
    try {
      const res = await generateVariantBarcode(item.variant_id);
      setItems((cur) => cur.map((it) => (it.variant_id === item.variant_id ? { ...it, barcode: res.barcode } : it)));
      onBarcodeGenerated?.(item.variant_id, res.barcode);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setGeneratingId(null);
    }
  };

  const handleMatchStock = () => {
    setCopies(
      Object.fromEntries(items.map((i) => [i.variant_id, Math.max(1, Math.min(500, Math.round(i.on_hand ?? 1)))])),
    );
  };

  const expandedLabels = useMemo(() => {
    const out: PrintableLabelItem[] = [];
    for (const item of items) {
      if (!item.barcode) continue;
      const count = Math.max(0, Math.min(500, copies[item.variant_id] ?? 1));
      for (let i = 0; i < count; i++) out.push(item);
    }
    return out;
  }, [items, copies]);

  const previewItem = items.find((i) => i.barcode) ?? items[0] ?? null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} className="max-w-lg overscroll-contain print:hidden">
          <DialogHeader>
            <DialogTitle>{t("Admin.Barcode.printLabelsTitle")}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">{t("Admin.Barcode.labelSize")}</span>
              <SegmentedControl
                aria-label={t("Admin.Barcode.labelSize")}
                value={size}
                onValueChange={setSize}
                options={[{ value: "40x30", label: "40 × 30 mm" }, { value: "58x40", label: "58 × 40 mm" }]}
              />
            </div>

            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} className="size-4 accent-foreground" />
                <span>{t("Admin.Barcode.showPrice")}</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={showSku} onChange={(e) => setShowSku(e.target.checked)} className="size-4 accent-foreground" />
                <span>{t("Admin.Barcode.showSku")}</span>
              </label>
              {items.some((i) => (i.on_hand ?? 0) > 1) && (
                <button type="button" onClick={handleMatchStock} className="ml-auto text-xs font-medium text-primary hover:underline">
                  {t("Admin.Barcode.matchStock")}
                </button>
              )}
            </div>

            {genError && <Notice tone="danger">{genError}</Notice>}

            <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-border p-2.5">
              {items.map((item) => (
                <div key={item.variant_id} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.title}{item.variant_label ? ` — ${item.variant_label}` : ""}</p>
                    <p className="font-mono text-xs text-muted-foreground">{item.barcode ?? t("Admin.Barcode.noBarcodeAssigned")}</p>
                  </div>
                  {item.barcode ? (
                    <input
                      type="number" min={0} max={500} value={copies[item.variant_id] ?? 1}
                      onChange={(e) => setCopies((cur) => ({ ...cur, [item.variant_id]: Math.max(0, parseInt(e.target.value || "0", 10) || 0) }))}
                      aria-label={t("Admin.Barcode.copies")}
                      className="h-9 w-16 rounded-lg border border-border bg-background px-2 text-center font-mono text-sm"
                    />
                  ) : (
                    <button type="button" disabled={generatingId === item.variant_id} onClick={() => handleGenerateMissing(item)} className={dButtonVariants({ variant: "outline", size: "sm" })}>
                      <Sparkles className="h-3.5 w-3.5" />{t("Admin.Barcode.generateCode")}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {previewItem?.barcode && (
              <div className="flex justify-center rounded-xl bg-muted/60 p-3">
                <ThermalLabelCard
                  item={previewItem}
                  size={size}
                  showPrice={showPrice}
                  showSku={showSku}
                  className="flex flex-col justify-between overflow-hidden rounded border border-border bg-white p-2 text-black shadow-xs"
                  style={{ width: size === "40x30" ? "160px" : "220px", minHeight: size === "40x30" ? "112px" : "148px" }}
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <button type="button" onClick={() => onOpenChange(false)} className={dButtonVariants({ variant: "outline" })}>
              {t("Admin.Common.cancel")}
            </button>
            <button type="button" disabled={expandedLabels.length === 0} onClick={() => window.print()} className={dButtonVariants()}>
              <Printer className="h-4 w-4" />
              {t("Admin.Barcode.printCount").replace("{count}", String(expandedLabels.length))}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ThermalLabelPrintSheet open={open} labels={expandedLabels} size={size} showPrice={showPrice} showSku={showSku} />
    </>
  );
}
