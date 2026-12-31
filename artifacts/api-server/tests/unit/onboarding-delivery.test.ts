import { describe, expect, it, vi } from "vitest";
import type { DbHandle } from "../../src/lib/store-db";
import { hasActiveDeliveryMethod, onboardingSteps } from "../../src/lib/onboarding-checklist";

function mockDeliveryDb(result: { count: number | null; error: { message: string } | null }): {
  db: DbHandle;
  from: ReturnType<typeof vi.fn>;
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
} {
  const eq = vi.fn().mockResolvedValue(result);
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  return { db: { from, rpc: vi.fn() } as unknown as DbHandle, from, select, eq };
}

describe("onboarding delivery_methods step (#822)", () => {
  it("returns 'done' when an active delivery method exists", () => {
    const steps = onboardingSteps({
      products: 1,
      whatsappConfigured: false,
      hasDeliveryMethod: true,
      storeStatus: "active",
      paused: false,
    });
    expect(steps.find((s) => s.id === "delivery_methods")).toEqual({ id: "delivery_methods", status: "done" });
  });

  it("returns 'todo' (never 'not_available') when no active delivery method exists", () => {
    const steps = onboardingSteps({
      products: 1,
      whatsappConfigured: true,
      hasDeliveryMethod: false,
      storeStatus: "active",
      paused: false,
    });
    expect(steps.find((s) => s.id === "delivery_methods")).toEqual({ id: "delivery_methods", status: "todo" });
  });

  it("queries delivery_methods with is_active = true", async () => {
    const active = mockDeliveryDb({ count: 2, error: null });
    await expect(hasActiveDeliveryMethod(active.db)).resolves.toBe(true);
    expect(active.from).toHaveBeenCalledWith("delivery_methods");
    expect(active.select).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(active.eq).toHaveBeenCalledWith("is_active", true);

    const empty = mockDeliveryDb({ count: 0, error: null });
    await expect(hasActiveDeliveryMethod(empty.db)).resolves.toBe(false);

    const nullable = mockDeliveryDb({ count: null, error: null });
    await expect(hasActiveDeliveryMethod(nullable.db)).resolves.toBe(false);
  });

  it("propagates database errors from hasActiveDeliveryMethod", async () => {
    const failing = mockDeliveryDb({ count: null, error: { message: "connection failed" } });
    await expect(hasActiveDeliveryMethod(failing.db)).rejects.toEqual({ message: "connection failed" });
  });
});
