import { describe, it, expect } from "vitest";
import { getT } from "@/lib/i18n/messages";
import { deriveStepStates, stepsFor } from "@/lib/order-tracking/deriveStepStates";
import { getStatusLabelFactory } from "@/pages/admin/order-detail/status-label";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";

// #493 review: the old courier_assigned status reads as ready_for_dispatch, a pickup order shows no shipped step and
// reads "ready for pickup", and the new statuses have their words in every language.

const at = (n: number) => new Date(Date.UTC(2026, 11, 19, 10, n)).toISOString();

describe("#493 status words and steps", () => {
  it("history written as courier_assigned before #493 marks the ready step done", () => {
    const states = deriveStepStates("cancelled", [
      { old_status: null, new_status: "pending", changed_at: at(1) },
      { old_status: "pending", new_status: "phone_verified", changed_at: at(2) },
      { old_status: "phone_verified", new_status: "courier_assigned", changed_at: at(3) },
    ]);
    expect(states).toEqual(["completed", "completed", "completed", "future", "future"]);
  });

  it("an old courier_assigned status shows the ready label on admin screens", () => {
    const t = getT("az") as (k: string) => string;
    expect(getStatusLabelFactory(t)("courier_assigned")).toBe(getStatusLabelFactory(t)("ready_for_dispatch"));
    expect(t(ORDER_STATUS_KEYS.courier_assigned)).toBe(t(ORDER_STATUS_KEYS.ready_for_dispatch));
  });

  it("a pickup order has no shipped step and reads ready for pickup", () => {
    expect(stepsFor(true).map((s) => s.key)).toEqual(["pending", "phone_verified", "ready_for_dispatch", "delivered"]);
    expect(deriveStepStates("ready_for_dispatch", [], true)).toEqual(["completed", "completed", "active", "future"]);
    // A pickup order shipped before #493 is at the ready step.
    expect(deriveStepStates("shipped", [], true)).toEqual(["completed", "completed", "active", "future"]);
    expect(deriveStepStates("delivered", [], true)).toEqual(["success", "success", "success", "success"]);
    const t = getT("az") as (k: string) => string;
    expect(getStatusLabelFactory(t, true)("ready_for_dispatch")).toBe("Götürməyə hazır");
    expect(getStatusLabelFactory(t, false)("ready_for_dispatch")).toBe("Göndərməyə hazır");
  });

  it.each(["az", "ru", "en"])("the new statuses have words in %s", (locale) => {
    const t = getT(locale) as (k: string) => string;
    for (const status of ["preparing", "ready_for_dispatch", "delivery_failed"]) {
      const key = ORDER_STATUS_KEYS[status];
      expect(t(key)).not.toBe(key);
      expect(getStatusLabelFactory(t)(status)).not.toMatch(/^Admin\./);
    }
    expect(t("Admin.OrderDetail.statusReadyForPickup")).not.toBe("Admin.OrderDetail.statusReadyForPickup");
    expect(t("OrderTracking.stepReadyPickup")).not.toBe("OrderTracking.stepReadyPickup");
  });
});
