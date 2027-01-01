import { Check, Truck } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { cn } from "@/lib/utils";

import { Progress } from "@/components/ui/progress";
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
              {t("StoreBuy.cart.freeLeft").replace("{amount}", formatAmount(remaining))}
            </span>
          </>
        )}
      </p>
      <Progress
        value={Math.min(amount, threshold)}
        max={threshold}
        label={t("StoreBuy.cart.freeProgress")}
        tone={reached ? "success" : "accent"}
        size="sm"
        track="border"
        spring
      />
    </div>
  );
}
