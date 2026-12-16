import { createPortal } from "react-dom";
import { ThermalLabelCard } from "./ThermalLabelCard";
import type { PrintableLabelItem } from "./BarcodeLabelPrintDialog";

const SIZE_DIMS: Record<"40x30" | "58x40", { widthMm: number; heightMm: number }> = {
  "40x30": { widthMm: 40, heightMm: 30 },
  "58x40": { widthMm: 58, heightMm: 40 },
};

export function ThermalLabelPrintSheet({
  open,
  labels,
  size,
  showPrice,
  showSku,
}: {
  open: boolean;
  labels: PrintableLabelItem[];
  size: "40x30" | "58x40";
  showPrice: boolean;
  showSku: boolean;
}) {
  if (!open || labels.length === 0 || typeof document === "undefined") return null;
  const dims = SIZE_DIMS[size];

  return createPortal(
    <div id="barcode-label-print-sheet" className="hidden print:block">
      <style>{`@media print {
        @page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: 0; }
        body { margin: 0 !important; padding: 0 !important; width: auto !important; }
        body > *:not(#barcode-label-print-sheet) { display: none !important; }
        #barcode-label-print-sheet { display: block !important; background: #fff !important; color: #000 !important; }
        .barcode-thermal-page {
          width: ${dims.widthMm}mm; height: ${dims.heightMm}mm; padding: 1.5mm 2mm;
          box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between;
          overflow: hidden; background: #fff; color: #000; break-after: page; page-break-after: always;
        }
        .barcode-thermal-page:last-child { break-after: auto; page-break-after: auto; }
      }`}</style>
      {labels.map((item, idx) => (
        <ThermalLabelCard
          key={`${item.variant_id}-${idx}`}
          item={item}
          size={size}
          showPrice={showPrice}
          showSku={showSku}
          className="barcode-thermal-page"
        />
      ))}
    </div>,
    document.body,
  );
}
