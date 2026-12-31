import { describe, it, expect } from "vitest";
import { uuidPrefixOrClause, uuidPrefixRange } from "@workspace/common";

// #354: one helper for "an order's 8-character short code is a uuid range", used by the API and the admin list.
describe("uuidPrefixRange", () => {
  it("gives inclusive lower-case bounds", () => {
    expect(uuidPrefixRange("C65753B7")).toEqual({
      from: "c65753b7-0000-0000-0000-000000000000",
      to: "c65753b7-ffff-ffff-ffff-ffffffffffff",
    });
  });

  it("builds the PostgREST or-clause for a column", () => {
    expect(uuidPrefixOrClause("order_id", "c65753b7")).toBe(
      "and(order_id.gte.c65753b7-0000-0000-0000-000000000000,order_id.lte.c65753b7-ffff-ffff-ffff-ffffffffffff)",
    );
  });
});
