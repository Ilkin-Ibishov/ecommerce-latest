import { Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

/**
 * Three-step progress strip for checkout. `current` is 1 (cart), 2 (details) or 3 (done).
 * Design D: done steps are ink dots with a check, the current step an ink ring, and the line between
 * steps fills with the shop's accent (it grows with a transform).
 */
export default function CheckoutSteps({ current }: { current: 1 | 2 | 3 }) {
  const { t } = useI18n();
  const steps = [t("Checkout.stepCart"), t("Checkout.stepDetails"), t("Checkout.stepDone")];
  return (
    <ol className="mb-6 flex items-center" aria-label={t("Checkout.placeOrder")}>
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current || current === 3;
        const active = n === current && current !== 3;
        return (
          <li key={label} className="flex flex-1 items-center last:flex-none" aria-current={active ? "step" : undefined}>
            <span className={cn("flex items-center gap-2 text-[13px] font-medium sm:text-sm", done || active ? "text-ink" : "text-muted-foreground")}>
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-[220ms] ease-d",
                  done ? "bg-ink text-background" : active ? "border-2 border-ink text-ink" : "border border-input text-muted-foreground",
                )}
              >
                {done ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : n}
              </span>
              <span className={cn(!active && !done && "sr-only sm:not-sr-only")}>{label}</span>
            </span>
            {n < steps.length && (
              <span className="mx-2 h-0.5 flex-1 overflow-hidden rounded-full bg-border sm:mx-3" aria-hidden="true">
                <span
                  className={cn(
                    "block h-full origin-left rounded-full bg-primary transition-transform duration-[400ms] ease-d motion-reduce:transition-none",
                    n < current ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
