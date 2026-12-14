import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

const STEP =
  "flex h-full items-center justify-center transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Design D quantity stepper: one outlined box, minus and plus at the ends, the number rolls in between. */
export function QuantityStepper({ value, onDecrease, onIncrease, canIncrease = true, className }: {
  value: number;
  onDecrease: () => void;
  onIncrease: () => void;
  canIncrease?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t("StoreBrowse.product.quantity")}
      className={cn("grid h-14 w-[132px] shrink-0 grid-cols-[44px_1fr_44px] overflow-hidden rounded-[10px] border border-input bg-background", className)}
    >
      <button type="button" onClick={onDecrease} disabled={value <= 1} aria-label={t("Aria.decreaseQuantity")} className={STEP}>
        <Minus size={18} aria-hidden />
      </button>
      <span key={value} className="d-pop flex items-center justify-center text-base font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={t("Aria.increaseQuantity")} className={STEP}>
        <Plus size={18} aria-hidden />
      </button>
    </div>
  );
}
