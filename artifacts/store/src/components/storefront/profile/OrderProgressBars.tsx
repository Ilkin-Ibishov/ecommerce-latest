import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const STEP_ORDER = ["pending", "phone_verified", "courier_assigned", "shipped", "delivered"];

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
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(id);
  }, []);
  const currentIdx = STEP_ORDER.indexOf(status);

  return (
    <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
      {BARS.map((bar, i) => {
        const reached = currentIdx >= STEP_ORDER.indexOf(bar.key);
        return (
          <span key={bar.key} className="flex flex-col gap-1.5">
            <span className="h-1 overflow-hidden rounded-full bg-border">
              <span
                className={cn(
                  "block h-full origin-left rounded-full bg-primary transition-transform duration-[600ms] ease-d motion-reduce:transition-none",
                  shown && reached ? "scale-x-100" : "scale-x-0",
                )}
                style={{ transitionDelay: `${i * 120}ms` }}
              />
            </span>
            <span className={cn("hidden truncate text-xs sm:block", reached ? "text-ink" : "text-subtle")}>{t(bar.label)}</span>
          </span>
        );
      })}
    </div>
  );
}
