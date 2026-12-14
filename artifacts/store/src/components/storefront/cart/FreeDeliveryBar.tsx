import { Check, Truck } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

interface FreeDeliveryBarProps {
  /** Goods amount counted towards the threshold. */
  amount: number;
  threshold: number;
  className?: string;
}

/**
 * "X AZN more for free delivery" with a thin bar. The bar fills in the shop's accent with a soft spring and
 * turns green once the threshold is reached. It grows with a transform (scaleX), never with width.
 */
export function FreeDeliveryBar({ amount, threshold, className }: FreeDeliveryBarProps) {
  const { t } = useI18n();
  const reached = amount >= threshold;
  const ratio = threshold > 0 ? Math.min(1, Math.max(0, amount / threshold)) : 1;
  const remaining = Math.max(0, threshold - amount);

  return (
    <div className={cn("flex flex-col gap-2 rounded-[10px] bg-muted p-3", className)}>
      <p className="flex items-center gap-2 text-sm text-text-2" aria-live="polite">
        {reached ? (
          <>
            <span className="flex size-5 items-center justify-center rounded-full bg-success text-white d-pop" aria-hidden="true">
              <Check size={12} strokeWidth={3} />
            </span>
            <span className="font-semibold text-ink">{t("StoreBuy.cart.freeReached")}</span>
          </>
        ) : (
          <>
            <Truck size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>
              {t("StoreBuy.cart.freeLeft").replace("{amount}", remaining.toFixed(2))}
            </span>
          </>
        )}
      </p>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-border"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={Math.round(threshold)}
        aria-valuenow={Math.round(Math.min(amount, threshold))}
        aria-label={t("StoreBuy.cart.freeProgress")}
      >
        <div
          className={cn(
            "h-full origin-left rounded-full transition-[transform,background-color] duration-[600ms] ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none",
            reached ? "bg-success" : "bg-primary",
          )}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}
