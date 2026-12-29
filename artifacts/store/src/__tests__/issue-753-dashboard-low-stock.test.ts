// @vitest-environment jsdom
// #753: Dashboard tile, "Waiting for you" queue item, and /admin/inventory?filter=low_stock count the same distinct products.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

vi.mock("@/lib/i18n/context");

import { EMPTY_KPIS } from "@/components/admin/dashboard/dashboard-summary";
import { buildQueue, lowStockOnlyCount } from "@/pages/admin/dashboard/queue-items";
import { TodayTiles } from "@/pages/admin/dashboard/TodayTiles";
import { extractLowStockProductIds } from "@/lib/inventory/low-stock-ids";

afterEach(() => cleanup());

const t = (key: string) => {
  if (key === "Admin.Shell.todayLowStock") return "{count} low stock";
  if (key === "Admin.Shell.todayLowStockMeta") return "{count} out of stock";
  if (key === "Admin.Shell.todayLowStockMetaNone") return "none out";
  if (key === "Admin.Shell.todayOutOfStockOnly") return "{count} sold out";
  return key;
};

describe("Issue #753 dashboard low-stock count alignment", () => {
  it("counts distinct low-stock products across buildQueue, lowStockOnlyCount, and extractLowStockProductIds (1 not 3)", () => {
    const variants = [
      { variant_id: "v-1", product_id: "p-1", product_title: "Box", variant_sku: "B-S", available_quantity: 2, threshold: 5, status: "low" as const },
      { variant_id: "v-2", product_id: "p-1", product_title: "Box", variant_sku: "B-M", available_quantity: 1, threshold: 5, status: "low" as const },
      { variant_id: "v-3", product_id: "p-1", product_title: "Box", variant_sku: "B-L", available_quantity: 0, threshold: 5, status: "out" as const },
    ];
    const signals = { low_stock_count: 3, out_of_stock_count: 1, dead_stock_count: 0, reorder_suggestions_count: 0 };

    const expected = extractLowStockProductIds(variants).size;
    expect(expected).toBe(1);
    expect(lowStockOnlyCount(variants)).toBe(1);

    const queue = buildQueue(t, EMPTY_KPIS, [], signals, variants);
    const item = queue.find((q) => q.id === "low-stock");
    expect(item?.title).toBe("1 low stock");
    expect(item?.meta).toBe("1 out of stock");
    expect(item?.href).toBe("/admin/inventory?filter=low_stock");
  });

  it("keeps the low-stock queue item visible when only out-of-stock variants exist", () => {
    const variants = [
      { variant_id: "v-o1", product_id: "p-o1", product_title: "Out A", variant_sku: "OA", available_quantity: 0, threshold: 5, status: "out" as const },
      { variant_id: "v-o2", product_id: "p-o2", product_title: "Out B", variant_sku: "OB", available_quantity: 0, threshold: 5, status: "out" as const },
    ];
    const signals = { low_stock_count: 2, out_of_stock_count: 2, dead_stock_count: 0, reorder_suggestions_count: 0 };

    expect(lowStockOnlyCount(variants)).toBe(0);
    const queue = buildQueue(t, EMPTY_KPIS, [], signals, variants);
    const item = queue.find((q) => q.id === "low-stock");
    expect(item).toBeTruthy();
    expect(item?.title).toBe("2 sold out");
    expect(item?.meta).toBe("none out");
  });

  it("never falls back to variant-based summary counts when lowStockSignals is empty, and shows em-dash on tile when null", () => {
    const signals = { low_stock_count: 5, out_of_stock_count: 1, dead_stock_count: 0, reorder_suggestions_count: 0 };

    expect(lowStockOnlyCount([])).toBe(0);
    const queue = buildQueue(t, EMPTY_KPIS, [], signals, []);
    const item = queue.find((q) => q.id === "low-stock");
    expect(item?.title).toBe("1 sold out");
    expect(item?.meta).toBe("none out");

    const { hook } = memoryLocation({ path: "/admin" });
    const { container } = render(
      React.createElement(Router, {
        hook,
        children: React.createElement(TodayTiles, {
          today: { revenue: 10, till: { sales: 1 }, online: { orders: 0 } },
          yesterday: { revenue: 5, till: { sales: 1 }, online: { orders: 0 } },
          loading: false,
          failed: false,
          lowStockCount: null,
        }),
      }),
    );
    const tileLink = container.querySelector('a[href="/admin/inventory?filter=low_stock"]');
    expect(tileLink?.textContent).toContain("—");
  });
});
