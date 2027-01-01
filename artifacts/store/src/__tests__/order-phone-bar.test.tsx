// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { OrderPhoneBar } from "@/pages/admin/order-detail/OrderPhoneBar";

// #943 A3: on a phone the order's next step is one sticky button; cancel and the rest sit behind "⋯".
const setPhone = (phone: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: phone && query === "(max-width: 767px)", addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
afterEach(() => { cleanup(); Reflect.deleteProperty(window, "matchMedia"); });

const bar = (next: string[], onPick = vi.fn()) => render(
  <OrderPhoneBar orderId="o1" status="phone_verified" next={next} label={(s) => s} canManage canReturn={false} onPick={onPick} />,
);

describe("OrderPhoneBar", () => {
  it("offers the first forward step the panel allows and picks it", () => {
    setPhone(true);
    const onPick = vi.fn();
    bar(["ready_for_dispatch", "preparing", "cancelled"], onPick);
    fireEvent.click(screen.getByRole("button", { name: /Admin\.OrderDetail\.nextStep/ }));
    expect(onPick).toHaveBeenCalledWith("preparing");
  });

  it("keeps cancel in the sheet, last", async () => {
    setPhone(true);
    const onPick = vi.fn();
    bar(["shipped", "cancelled"], onPick);
    fireEvent.click(await screen.findByRole("button", { name: /Admin\.Common\.moreActions/ }));
    const sheet = await screen.findByRole("dialog");
    const lines = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((x) => x && x.startsWith("Admin."));
    expect(lines.at(-1)).toBe("Admin.OrderDetail.cancelOrder");
    fireEvent.click(within(sheet).getByRole("button", { name: "Admin.OrderDetail.cancelOrder" }));
    expect(onPick).toHaveBeenCalledWith("cancelled");
  });

  it("draws nothing on a wide screen", () => {
    setPhone(false);
    const { container } = bar(["shipped"]);
    expect(container.textContent).toBe("");
  });
});
