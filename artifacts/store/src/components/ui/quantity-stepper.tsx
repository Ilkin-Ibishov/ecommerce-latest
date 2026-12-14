import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

const SIZES = {
  /** Product page: a 56 px box beside the add-to-cart button. */
  lg: { box: "h-14 w-[132px] grid-cols-[44px_1fr_44px]", step: "h-full", value: "text-base", icon: 18 },
  /** Cart line: 44 px taps on the phone, 36 px from sm up. */
  sm: { box: "grid-cols-[auto_2rem_auto]", step: "size-11 sm:size-9", value: "text-sm", icon: 14 },
} as const;

/** Design D quantity stepper: one outlined box, minus and plus at the ends, the number pops in between. */
export function QuantityStepper({ value, onDecrease, onIncrease, canDecrease = value > 1, canIncrease = true, size = "lg", className }: {
  value: number;
  onDecrease: () => void;
  onIncrease: () => void;
  canDecrease?: boolean;
  canIncrease?: boolean;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { t } = useI18n();
  const s = SIZES[size];
  const step = cn(
    "flex items-center justify-center text-ink transition-colors duration-(--d-touch) ease-d hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    s.step,
  );
  return (
    <div
      role="group"
      aria-label={t("StoreBrowse.product.quantity")}
      className={cn("grid shrink-0 touch-manipulation overflow-hidden rounded-[10px] border border-input bg-background", s.box, className)}
    >
      <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label={t("Aria.decreaseQuantity")} className={step}>
        <Minus size={s.icon} aria-hidden="true" />
      </button>
      <span key={value} className={cn("d-pop tabular flex items-center justify-center font-semibold", s.value)} aria-live="polite">
        {value}
      </span>
      <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={t("Aria.increaseQuantity")} className={step}>
        <Plus size={s.icon} aria-hidden="true" />
      </button>
    </div>
  );
}
