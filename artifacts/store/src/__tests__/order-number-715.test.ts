import { describe, it, expect } from "vitest";
import { orderLabel, orderNo, parseOrderNumberSearch } from "@workspace/common";
import { buildOrderSearchOrFilter } from "@/lib/queries/orders";
import { toSource } from "@/lib/returns";

// #715: orders are named by the store's running number ("#1001"); the id stays the key and stays in links.
const ID = "c65753b7-1a2b-4c3d-8e9f-0123456789ab";

describe("#715 order label", () => {
  it("names an order by its number", () => {
    expect(orderNo({ id: ID, order_number: 1001 })).toBe("1001");
    expect(orderLabel({ id: ID, order_number: 1001 })).toBe("#1001");
  });

  it("falls back to the id's first 8 characters for a row without a number", () => {
    expect(orderLabel({ id: ID })).toBe("#C65753B7");
    expect(orderLabel({ id: ID, order_number: null })).toBe("#C65753B7");
  });
});

describe("#715 order search", () => {
  it("reads 1001 and #1001 as an order number, and nothing else as one", () => {
    expect(parseOrderNumberSearch("1001")).toBe(1001);
    expect(parseOrderNumberSearch(" #1042 ")).toBe(1042);
    expect(parseOrderNumberSearch("1000")).toBeNull();
    expect(parseOrderNumberSearch("C65753B7")).toBeNull();
    expect(parseOrderNumberSearch("Aysel")).toBeNull();
  });

  it("the order list finds an order by number, and still by the old code, name and phone", () => {
    const byNumber = buildOrderSearchOrFilter("#1001");
    expect(byNumber).toContain("order_number.eq.1001");
    expect(byNumber).toContain("customer_phone.ilike");
    const byCode = buildOrderSearchOrFilter("#C65753B7");
    expect(byCode).toContain("and(id.gte.c65753b7-0000-0000-0000-000000000000,id.lte.c65753b7-ffff-ffff-ffff-ffffffffffff)");
    expect(byCode).not.toContain("order_number");
  });
});

describe("#715 returns", () => {
  it("an order return names the order by its number", () => {
    expect(toSource({ source: "order", order_id: ID, order_number: 1003, lines: [] }).label).toBe("1003");
    expect(toSource({ source: "order", order_id: ID, lines: [] }).label).toBe("C65753B7");
  });
});
