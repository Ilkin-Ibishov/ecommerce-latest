import { describe, it, expect } from "vitest";
import { mapDbError } from "../../src/lib/db-error.js";

describe("zero-price sale guard db error mappings", () => {
  it("maps ST093, ST094, and ST095 to exact statuses and error keys", () => {
    expect(mapDbError({ code: "ST093", message: "Zero price not allowed" })).toEqual({
      status: 403,
      body: { error: "zero_sale_not_allowed", code: "ST093" },
      isInternal: false,
    });
    expect(mapDbError({ code: "ST094", message: "Zero price disabled" })).toEqual({
      status: 409,
      body: { error: "zero_sale_disabled", code: "ST094" },
      isInternal: false,
    });
    expect(mapDbError({ code: "ST095", message: "Reason note required" })).toEqual({
      status: 400,
      body: { error: "zero_sale_note_required", code: "ST095" },
      isInternal: false,
    });
  });
});
