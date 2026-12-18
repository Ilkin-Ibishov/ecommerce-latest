// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { render, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { TodayTiles, salesChange, salesCount, type DaySales } from "@/pages/admin/dashboard/TodayTiles";

// Rendered with createElement (this glob only picks up .test.ts files, so no JSX here).
afterEach(() => cleanup());
function summary(revenue: number, till: number, online: number): DaySales {
  return { revenue, till: { sales: till }, online: { orders: online } };
}

describe("salesChange", () => {
  it("reports up with a rounded percent", () => {
    expect(salesChange(150, 100)).toEqual({ dir: "up", pct: 50 });
  });
  it("reports down with a negative percent", () => {
    expect(salesChange(80, 100)).toEqual({ dir: "down", pct: -20 });
  });
  it("returns null when yesterday had no sales", () => {
    expect(salesChange(50, 0)).toBeNull();
  });
  it("reports flat when equal", () => {
    expect(salesChange(100, 100)).toEqual({ dir: "flat", pct: 0 });
  });
});

describe("salesCount", () => {
  it("adds till sales and online orders", () => {
    expect(salesCount(summary(0, 3, 2))).toBe(5);
  });
});

describe("TodayTiles", () => {
  type Props = Partial<Parameters<typeof TodayTiles>[0]>;
  function renderTiles(props: Props = {}) {
    const { hook } = memoryLocation({ path: "/admin" });
    const { container } = render(
      createElement(
        I18nProvider,
        { locale: "en", includeAdmin: true },
        createElement(
          Router,
          { hook },
          createElement(TodayTiles, {
            today: summary(150, 3, 2),
            yesterday: summary(100, 1, 1),
            loading: false,
            failed: false,
            lowStockCount: 4,
            ...props,
          }),
        ),
      ),
    );
    return container;
  }

  it("shows the till and online split and the change against yesterday", () => {
    const c = renderTiles();
    expect(c.textContent).toContain("3 at the till · 2 online");
    expect(c.textContent).toContain("▲ 50%");
    expect(c.textContent).toContain("Yesterday:");
    expect(c.querySelector("a")?.getAttribute("href")).toBe("/admin/inventory/reorder");
    expect(c.textContent).toContain("4");
  });

  it("shows a down arrow when today is below yesterday", () => {
    const c = renderTiles({ today: summary(80, 1, 0), yesterday: summary(100, 1, 1) });
    expect(c.textContent).toContain("▼ 20%");
  });

  it("shows no percent when yesterday had no sales, but still the Yesterday line", () => {
    const c = renderTiles({ yesterday: summary(0, 0, 0) });
    expect(c.textContent).not.toContain("%");
    expect(c.textContent).toContain("Yesterday:");
  });

  it("a failed load shows a dash in both number tiles and no percent", () => {
    const c = renderTiles({ failed: true, today: null, yesterday: null });
    expect(c.textContent?.match(/—/g)).toHaveLength(2);
    expect(c.textContent).not.toContain("%");
    expect(c.textContent).not.toContain("Yesterday:");
  });

  it("while loading shows no numbers", () => {
    const c = renderTiles({ loading: true, today: null, yesterday: null });
    expect(c.textContent).toBe("");
  });
});
