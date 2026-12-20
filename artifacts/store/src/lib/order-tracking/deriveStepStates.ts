export const HAPPY_PATH_STEPS = [
  { key: "pending", labelKey: "OrderTracking.stepPending" },
  { key: "phone_verified", labelKey: "OrderTracking.stepVerified" },
  { key: "ready_for_dispatch", labelKey: "OrderTracking.stepReady" },
  { key: "shipped", labelKey: "OrderTracking.stepShipped" },
  { key: "delivered", labelKey: "OrderTracking.stepDelivered" },
] as const;

export const STEP_INDEX: Record<string, number> = {
  pending: 0,
  phone_verified: 1,
  preparing: 1,
  ready_for_dispatch: 2,
  shipped: 3,
  delivery_failed: 3,
  delivered: 4,
};

/** #493: a pickup order is never shipped; its ready step reads "ready for pickup" and the next step is delivered. */
export const PICKUP_STEPS = [
  { key: "pending", labelKey: "OrderTracking.stepPending" },
  { key: "phone_verified", labelKey: "OrderTracking.stepVerified" },
  { key: "ready_for_dispatch", labelKey: "OrderTracking.stepReadyPickup" },
  { key: "delivered", labelKey: "OrderTracking.stepDelivered" },
] as const;

// A pickup order shipped before #493 counts as ready for pickup.
const PICKUP_STEP_INDEX: Record<string, number> = {
  pending: 0,
  phone_verified: 1,
  preparing: 1,
  ready_for_dispatch: 2,
  shipped: 2,
  delivered: 3,
};

export function stepsFor(isPickup: boolean) {
  return isPickup ? PICKUP_STEPS : HAPPY_PATH_STEPS;
}

export function stepIndexFor(status: string, isPickup: boolean): number {
  return (isPickup ? PICKUP_STEP_INDEX : STEP_INDEX)[status] ?? 0;
}

export type StepState = "completed" | "active" | "future" | "success" | "failure";

export interface StatusHistoryEntry {
  old_status: string | null;
  new_status: string;
  changed_at: string;
}

/**
 * Derives the visual state for each step in the order tracking timeline.
 *
 * - "delivered" → all steps become "success"
 * - "cancelled" / "refused_at_delivery" → steps that appear in history are "completed", rest are "future"
 *   (the component renders a separate failure badge at the terminal point)
 * - Normal progression → steps before current are "completed", current is "active", rest are "future"
 */
export function deriveStepStates(
  status: string,
  history: StatusHistoryEntry[],
  isPickup = false,
): StepState[] {
  const steps = stepsFor(isPickup);
  // If delivered, all steps are success
  if (status === "delivered") return Array(steps.length).fill("success") as StepState[];

  // If terminal failure, derive from history which steps were completed
  if (status === "cancelled" || status === "refused_at_delivery") {
    // Status history written before #493 names ready_for_dispatch by its old name, courier_assigned.
    const completedStatuses = new Set(history.map((h) =>
      h.new_status === "courier_assigned" || (isPickup && h.new_status === "shipped") ? "ready_for_dispatch" : h.new_status));
    return steps.map((step) => {
      if (completedStatuses.has(step.key) && (step.key as string) !== status)
        return "completed";
      return "future";
    });
    // Component renders a separate failure badge at the terminal point
  }

  // Normal progression
  const currentIdx = stepIndexFor(status, isPickup);
  return steps.map((_, i) => {
    if (i < currentIdx) return "completed";
    if (i === currentIdx) return "active";
    return "future";
  });
}
