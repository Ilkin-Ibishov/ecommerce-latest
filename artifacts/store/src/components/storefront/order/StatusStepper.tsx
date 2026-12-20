import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import {
  deriveStepStates,
  stepIndexFor,
  stepsFor,
  type StatusHistoryEntry,
  type StepState,
} from "@/lib/order-tracking/deriveStepStates";

export interface StatusStepperProps {
  status: string;
  history: StatusHistoryEntry[];
  locale: string;
  /** #493: a pickup order shows no shipped step. */
  isPickup?: boolean;
}

const LOCALE_MAP: Record<string, string> = {
  az: "az-AZ",
  ru: "ru-RU",
  en: "en-US",
};

function formatTimestamp(changedAt: string, locale: string): string {
  const dateLocale = LOCALE_MAP[locale] || "en-US";
  const date = new Date(changedAt);
  return date.toLocaleDateString(dateLocale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StepDot({ state }: { state: StepState }) {
  const done = state === "completed" || state === "success";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative z-10 mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-2 bg-background transition-colors duration-[220ms] ease-d",
        done && "border-ink bg-ink text-background",
        state === "active" && "border-ink",
        (state === "future" || state === "failure") && "border-input",
      )}
    >
      {done && (
        <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      {state === "active" && <span className="size-1.5 rounded-full bg-ink motion-safe:animate-pulse" />}
    </span>
  );
}

/**
 * Order progress as a vertical timeline (OrderTrack board): done steps are ink dots, the current step an
 * ink ring with a bold label, and the line between reached steps fills with the shop's accent, one
 * segment after another (off under reduced motion). A cancelled or refused order shows its reason below.
 */
export function StatusStepper({ status, history, locale, isPickup = false }: StatusStepperProps) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const steps = stepsFor(isPickup);
  const stepStates = deriveStepStates(status, history, isPickup);
  const currentStepIdx = stepStates.findIndex((s) => s === "active");
  const activeIdx = currentStepIdx >= 0 ? currentStepIdx : stepIndexFor(status, isPickup);
  const currentStepLabel = t(steps[activeIdx].labelKey);
  const isTerminalFailure = status === "cancelled" || status === "refused_at_delivery";
  const reached = (s: StepState | undefined) => s === "completed" || s === "success" || s === "active";

  return (
    <div className="w-full">
      <ol
        aria-label={t("StoreBuy.track.progressLabel")
          .replace("{step}", String(activeIdx + 1))
          .replace("{total}", String(steps.length))
          .replace("{label}", currentStepLabel)}
      >
        {steps.map((step, i) => {
          const state = stepStates[i];
          const isLast = i === steps.length - 1;
          const done = state === "completed" || state === "success";
          const historyEntry = done ? history.find((h) => h.new_status === step.key) : undefined;
          const lineFilled = shown && done && reached(stepStates[i + 1]);

          return (
            <li
              key={step.key}
              className="grid min-h-[60px] grid-cols-[18px_minmax(0,1fr)_auto] gap-x-3.5"
              {...(state === "active" ? { "aria-current": "step" as const } : {})}
            >
              <span className="flex flex-col items-center">
                <StepDot state={state} />
                {!isLast && (
                  <span className="relative -mb-0.5 w-0.5 flex-1 overflow-hidden bg-border" aria-hidden="true">
                    <span
                      className={cn(
                        "absolute inset-0 origin-top bg-primary transition-transform duration-[400ms] ease-d motion-reduce:transition-none",
                        lineFilled ? "scale-y-100" : "scale-y-0",
                      )}
                      style={{ transitionDelay: `${i * 120}ms` }}
                    />
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "pb-5 text-[15px] leading-snug sm:text-base",
                  state === "active" ? "font-bold text-ink" : done ? "font-medium text-ink" : "font-medium text-muted-foreground",
                )}
              >
                {t(step.labelKey)}
              </span>
              <span className="tabular pt-0.5 text-[13px] text-muted-foreground sm:text-sm">
                {historyEntry ? formatTimestamp(historyEntry.changed_at, locale) : ""}
              </span>
            </li>
          );
        })}
      </ol>

      {isTerminalFailure && (
        <p className="mt-1 inline-flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-1.5 text-sm font-medium text-destructive">
          {status === "cancelled"
            ? t("OrderTracking.statusCancelled")
            : t("OrderTracking.statusRefusedAtDelivery")}
        </p>
      )}
    </div>
  );
}
