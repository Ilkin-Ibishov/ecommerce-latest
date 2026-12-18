// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { render, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { TodayTiles, salesChange, salesCount } from "@/pages/admin/dashboard/TodayTiles";
import type { MoneySummary } from "@/components/admin/money/money-api";

// Rendered with createElement (this glob only picks up .test.ts files, so no JSX here).
afterEach(() => cleanup());
function summary(revenue: number, tillSales: number, onlineOrders: number): MoneySummary {
  return {
    revenue,
    till: { sales: tillSales, revenue: 0, cogs: 0 },
    online: { orders: onlineOrders, goods: 0, delivery_fees: 0, cogs: 0 },
  } as unknown as MoneySummary;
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
  it("shows the till and online split and the change against yesterday", () => {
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
          }),
        ),
      ),
    );
    const html = container.innerHTML;
    expect(html).toContain("3 at the till · 2 online");
    expect(html).toContain("▲ 50%");
    expect(html).toContain("/admin/inventory/reorder");
  });
});
