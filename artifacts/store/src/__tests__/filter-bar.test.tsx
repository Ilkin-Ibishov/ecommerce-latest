// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { FilterBar } from "@/components/admin/FilterBar";

// #943 A2: on a phone one "Filtr" button opens every filter; chosen ones show as chips that remove themselves.
afterEach(() => cleanup());

const groups = [{
  label: "Status",
  active: "preparing",
  items: [
    { key: "", label: "All", href: "/admin/orders" },
    { key: "preparing", label: "Preparing", href: "/admin/orders?status=preparing" },
  ],
}];

describe("FilterBar", () => {
  it("shows the chosen filters as removable chips and a count on the button", () => {
    render(<FilterBar groups={groups} active={[{ key: "status", label: "Preparing", href: "/admin/orders" }]} clearHref="/admin/orders" />);
    const chip = screen.getByRole("link", { name: /Admin\.Common\.filterRemove/ });
    expect(chip.textContent).toContain("Preparing");
    expect(chip.getAttribute("href")).toBe("/admin/orders");
    expect(screen.getByRole("button", { name: /Admin\.Common\.filter/ }).textContent).toContain("1");
  });

  it("opens the sheet with every choice and marks the chosen one", async () => {
    render(<FilterBar groups={groups} active={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Admin\.Common\.filter/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("link", { name: "Preparing" }).getAttribute("aria-current")).toBe("true");
    expect(within(sheet).getByRole("link", { name: "All" }).getAttribute("aria-current")).toBeNull();
  });
});
