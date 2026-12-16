import { formatAzn } from "@/lib/format-money";
import { BarcodeLabelSvg } from "./BarcodeLabelSvg";
import type { PrintableLabelItem } from "./BarcodeLabelPrintDialog";

interface ThermalLabelCardProps {
  item: PrintableLabelItem;
  size: "40x30" | "58x40";
  showPrice: boolean;
  showSku: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function ThermalLabelCard({
  item,
  size,
  showPrice,
  showSku,
  className,
  style,
}: ThermalLabelCardProps) {
  const barHeight = size === "40x30" ? 24 : 34;
  return (
    <div className={className} style={style}>
      <div className="flex items-start justify-between gap-1 text-black">
        <span className="line-clamp-2 text-[9px] font-semibold leading-tight">
          {item.title}
          {item.variant_label ? ` (${item.variant_label})` : ""}
        </span>
        {showPrice && (
          <span className="shrink-0 text-[10px] font-bold tabular-nums">
            {formatAzn(item.price)}
          </span>
        )}
      </div>
      {showSku && item.sku && (
        <p className="truncate font-mono text-[8px] text-neutral-700 print:text-black">{item.sku}</p>
      )}
      {item.barcode && <BarcodeLabelSvg code={item.barcode} height={barHeight} className="w-full" />}
    </div>
  );
}
