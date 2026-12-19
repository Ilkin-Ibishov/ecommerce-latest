import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

import { Progress } from "@/components/ui/progress";
// #493: preparing and ready fill the "confirmed" bar, a failed attempt keeps the "shipped" bar filled.
const STEP_ORDER = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed", "delivered"];

const BARS = [
  { key: "pending", label: "OrderTracking.stepPending" },
  { key: "phone_verified", label: "OrderTracking.stepVerified" },
  { key: "shipped", label: "OrderTracking.stepShipped" },
  { key: "delivered", label: "OrderTracking.stepDelivered" },
];

/**
 * Four short bars under an order: each reached stage fills with the shop's accent, left to right with a
 * small delay between bars (off under reduced motion). Labels show from the tablet width up.
 */
export function OrderProgressBars({ status }: { status: string }) {
  const { t } = useI18n();
  const currentIdx = STEP_ORDER.indexOf(status);

  return (
    <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
      {BARS.map((bar, i) => {
        const reached = currentIdx >= STEP_ORDER.indexOf(bar.key);
        return (
          <span key={bar.key} className="flex flex-col gap-1.5">
            <Progress value={reached ? 1 : 0} max={1} size="thin" track="border" growIn delayMs={i * 120} decorative />
            <span className={cn("hidden truncate text-xs sm:block", reached ? "text-ink" : "text-subtle")}>{t(bar.label)}</span>
          </span>
        );
      })}
    </div>
  );
}
