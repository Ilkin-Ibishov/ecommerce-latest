import type { CSSProperties } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

const BASE_ROAD = ["pending", "phone_verified", "ready_for_dispatch", "shipped", "delivered"];
// #493: the optional preparing step shows on the road only while the order is in it.
const PREPARING_ROAD = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivered"];
// #493: a pickup order is never on the way; one shipped before #493 stands at the ready step.
const PICKUP_ROAD = ["pending", "phone_verified", "ready_for_dispatch", "delivered"];
const PICKUP_PREPARING_ROAD = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "delivered"];

/**
 * Where an order is on its road: placed, confirmed by phone, (preparing,) ready to go out, on the way, delivered.
 * Steps passed are ink, the current one is marked, a refused or cancelled order ends in a red step, and a failed
 * delivery attempt shows red where "on the way" stands, with delivered still ahead.
 * Read-only: the status itself still changes in the status panel. Vertical on a phone, a row from tablet up.
 */
export function OrderTimeline({
  status,
  label,
  ariaLabel,
  isPickup = false,
}: {
  status: string;
  label: (status: string) => string;
  ariaLabel: string;
  isPickup?: boolean;
}) {
  const ROAD = isPickup
    ? (status === "preparing" ? PICKUP_PREPARING_ROAD : PICKUP_ROAD)
    : (status === "preparing" ? PREPARING_ROAD : BASE_ROAD);
  const refused = status === "refused_at_delivery";
  const cancelled = status === "cancelled";
  const failed = status === "delivery_failed";
  // A refused order went all the way to the door; a cancelled one shows only the red end (its stage is unknown).
  const at = isPickup && status === "shipped" ? "ready_for_dispatch" : status;
  const reached = refused ? ROAD.length - 1 : cancelled ? -1 : failed ? ROAD.indexOf("shipped") : ROAD.indexOf(at);
  const steps: { key: string; state: "done" | "current" | "todo" | "stop" }[] = ROAD.map((s, i) => ({
    key: s,
    state: i < reached || (i === reached && s === "delivered") ? "done" : i === reached ? "current" : "todo",
  }));
  if (failed) {
    steps.splice(reached, 1, { key: status, state: "stop" });
  }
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
