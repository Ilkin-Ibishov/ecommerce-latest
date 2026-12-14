import type { CSSProperties } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ROAD = ["pending", "phone_verified", "courier_assigned", "shipped", "delivered"] as const;

/**
 * Where an order is on its road: placed, confirmed by phone, courier set, on the way, delivered.
 * Steps passed are ink, the current one is marked, a refused or cancelled order ends in a red step.
 * Read-only: the status itself still changes in the status panel. Vertical on a phone, a row from tablet up.
 */
export function OrderTimeline({
  status,
  label,
  ariaLabel,
}: {
  status: string;
  label: (status: string) => string;
  ariaLabel: string;
}) {
  const refused = status === "refused_at_delivery";
  const cancelled = status === "cancelled";
  // A refused order went all the way to the door; a cancelled one shows only the red end (its stage is unknown).
  const reached = refused ? ROAD.length - 1 : cancelled ? -1 : ROAD.indexOf(status as (typeof ROAD)[number]);
  const steps: { key: string; state: "done" | "current" | "todo" | "stop" }[] = ROAD.map((s, i) => ({
    key: s,
    state: i < reached || (i === reached && s === "delivered") ? "done" : i === reached ? "current" : "todo",
  }));
  if (refused || cancelled) {
    steps.splice(refused ? ROAD.length - 1 : 0, refused ? 1 : ROAD.length, { key: status, state: "stop" });
  }

  return (
    <ol aria-label={ariaLabel} className="grid gap-0 sm:auto-cols-fr sm:grid-flow-col sm:gap-1.5">
      {steps.map((step, i) => (
        <li
          key={step.key}
          aria-current={step.state === "current" || step.state === "stop" ? "step" : undefined}
          className="d-rise relative flex gap-3 pb-4 last:pb-0 sm:flex-col sm:gap-2 sm:pb-0"
          style={{ "--i": i } as CSSProperties}
        >
          {/* Phone: a dot on a vertical line. Tablet up: a 3 px bar above the label. */}
          <span className="relative flex w-5 shrink-0 justify-center sm:hidden">
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn("absolute top-5 bottom-[-16px] w-px", step.state === "done" ? "bg-foreground" : "bg-border")}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "relative mt-0.5 flex size-5 items-center justify-center rounded-full border text-background",
                step.state === "done" && "border-foreground bg-foreground",
                step.state === "current" && "border-2 border-foreground bg-background",
                step.state === "todo" && "border-input bg-background",
                step.state === "stop" && "border-destructive bg-destructive",
              )}
            >
              {step.state === "done" && <Check size={12} strokeWidth={3} />}
              {step.state === "stop" && <X size={12} strokeWidth={3} />}
            </span>
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "hidden h-[3px] rounded-full transition-colors duration-[400ms] sm:block",
              step.state === "done" || step.state === "current" ? "bg-foreground" : step.state === "stop" ? "bg-destructive" : "bg-border",
            )}
          />
          <span
            className={cn(
              "text-sm sm:text-xs",
              step.state === "todo" ? "text-muted-foreground" : "font-medium text-ink",
              step.state === "stop" && "text-destructive",
            )}
          >
            {label(step.key)}
          </span>
        </li>
      ))}
    </ol>
  );
}
