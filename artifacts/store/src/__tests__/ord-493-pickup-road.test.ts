// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";
import { OrderTimeline } from "@/components/admin/sell-ui/OrderTimeline";

// #493 review: a pickup order's road on the order page has no "on the way" step.

afterEach(cleanup);

describe("#493 pickup road", () => {
  it("a delivery order shows the shipped step, a pickup order does not", () => {
    const label = (s: string) => s;
    const delivery = render(React.createElement(OrderTimeline, { status: "ready_for_dispatch", label, ariaLabel: "road" }));
    expect(delivery.container.textContent).toContain("shipped");
    cleanup();
    const pickup = render(React.createElement(OrderTimeline, { status: "ready_for_dispatch", label, ariaLabel: "road", isPickup: true }));
    expect(pickup.container.textContent).not.toContain("shipped");
    expect(pickup.container.querySelectorAll("li")).toHaveLength(4);
  });

  it("a pickup order shipped before #493 stands at the ready step", () => {
    const label = (s: string) => s;
    const { container } = render(React.createElement(OrderTimeline, { status: "shipped", label, ariaLabel: "road", isPickup: true }));
    const current = container.querySelector('li[aria-current="step"]');
    expect(current?.textContent).toContain("ready_for_dispatch");
  });
});
