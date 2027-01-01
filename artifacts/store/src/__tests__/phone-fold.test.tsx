// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PhoneFold, revealAndScroll } from "@/pages/admin/order-detail/PhoneFold";

// #943 A3: on a phone the order's record panels start folded; a "⋯" line opens the fold before it scrolls.
const setPhone = (phone: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: phone && query === "(max-width: 767px)", addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
afterEach(() => { cleanup(); Reflect.deleteProperty(window, "matchMedia"); });

const panel = <section><h2 id="order-calls">Calls</h2><p>two calls</p></section>;

describe("PhoneFold", () => {
  it("folds on a phone with the count, and opens for a jump", () => {
    setPhone(true);
    const { container } = render(<PhoneFold title="Calls" count={2}>{panel}</PhoneFold>);
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(container.querySelector("summary")?.textContent).toContain("2");
    revealAndScroll("order-calls");
    expect(details.open).toBe(true);
  });

  it("keeps the panel open on a wide screen, in the same tree", () => {
    setPhone(false);
    const { container } = render(<PhoneFold title="Calls" count={2}>{panel}</PhoneFold>);
    expect(container.querySelector("details")?.open).toBe(true);
    expect(screen.getByText("two calls")).toBeTruthy();
  });
});
