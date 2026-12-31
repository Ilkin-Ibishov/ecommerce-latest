import { describe, it, expect } from "vitest";
import { buildOrderSearchOrFilter } from "@workspace/common";
import { getOrders } from "@/lib/queries/orders";

function makeChain(result: { data?: unknown; count?: number; error?: unknown }, spies?: { range?: unknown[] }) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    or: () => chain,
    neq: () => chain,
    ilike: () => chain,
    gte: () => chain,
    lte: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    range: (...a: unknown[]) => { spies?.range?.push(a); return chain; },
    then: (resolve: (v: unknown) => void) => resolve({ data: result.data ?? [], count: result.count ?? 0, error: result.error ?? null }),
  };
  return chain;
}

describe("ORD-013: getOrders query builder and error handling", () => {
  it("quotes commas/parens, matches #ABCD1234 hex prefix, applies dates, and throws on error", async () => {
    const orFilter = buildOrderSearchOrFilter("Əliyev, Bakı (1)");
    expect(orFilter).toContain('"%' + "Əliyev, Bakı (1)" + '%"');
    expect(buildOrderSearchOrFilter("#ABCD1234")).toContain("and(id.gte.abcd1234-0000-0000-0000-000000000000,id.lte.abcd1234-ffff-ffff-ffff-ffffffffffff)");

    const spies = { range: [] as unknown[] };
    const client = { from: () => makeChain({ data: [], count: 0, error: { message: "DB error" } }, spies) };
    await expect(getOrders(client as never, { offset: 25, limit: 25, search: "test", from: "2026-01-01", to: "2026-01-31" })).rejects.toEqual({ message: "DB error" });
    expect(spies.range[0]).toEqual([25, 49]);
  });
});
