import type { CSSProperties } from "react";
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
 * Read-only: the status itself still changes in the status panel. A row of bars on every width (#943 A3: a phone
 * showed it as a tall vertical list that pushed the order below the fold).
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
    <ol aria-label={ariaLabel} className="grid auto-cols-fr grid-flow-col gap-1.5">
      {steps.map((step, i) => (
        <li
          key={step.key}
          aria-current={step.state === "current" || step.state === "stop" ? "step" : undefined}
          className="d-rise relative flex min-w-0 flex-col gap-2"
          style={{ "--i": i } as CSSProperties}
        >
          <span
            aria-hidden="true"
            className={cn(
              "block h-[3px] rounded-full transition-colors duration-[400ms]",
              step.state === "done" ? "bg-foreground" : step.state === "current" ? "bg-primary" : step.state === "stop" ? "bg-destructive" : "bg-border",
            )}
          />
          <span
            className={cn(
              "hyphens-auto break-words text-[11px] leading-tight sm:text-xs",
              step.state === "todo" ? "text-muted-foreground" : step.state === "current" ? "font-semibold text-ink" : "text-ink",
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
