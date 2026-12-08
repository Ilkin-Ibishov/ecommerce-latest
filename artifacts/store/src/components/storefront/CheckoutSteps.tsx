import { Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

/** Three-step progress strip for checkout. `current` is 1 (cart), 2 (details) or 3 (done). */
export default function CheckoutSteps({ current }: { current: 1 | 2 | 3 }) {
  const { t } = useI18n();
  const steps = [t("Checkout.stepCart"), t("Checkout.stepDetails"), t("Checkout.stepDone")];
  return (
    <ol className="flex items-center mb-8" aria-label={t("Checkout.placeOrder")}>
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current || current === 3;
        const active = n === current && current !== 3;
        return (
          <li key={label} className="flex items-center flex-1 last:flex-none" aria-current={active ? "step" : undefined}>
            <span
              className={`flex items-center gap-2 text-sm font-medium ${done || active ? "text-foreground" : "text-muted-foreground"}`}
            >
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors duration-300 ${
                  done ? "bg-primary text-primary-foreground" : active ? "border-2 border-primary text-primary" : "border border-border"
                }`}
              >
                {done ? <Check size={14} strokeWidth={3} /> : n}
              </span>
              {label}
            </span>
            {n < steps.length && (
              <span className={`flex-1 h-0.5 mx-3 rounded-full transition-colors duration-500 ${n < current ? "bg-primary" : "bg-border"}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
