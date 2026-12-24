import { describe, it, expect } from "vitest";
import { PostCounterSaleBody } from "@workspace/api-zod";
import { mapDbError } from "../../src/lib/db-error.js";

const body = (line: Record<string, unknown>) => ({
  id: "00000000-0000-4000-8000-000000000001", sold_at: "2026-12-22T10:00:00Z", payment_method: "cash", displayed_total: 27,
  lines: [{ variant_id: "00000000-0000-4000-8000-000000000002", quantity: 3, charged_unit_price: 10, ...line }],
});

describe("a till line's own discount", () => {
  it("maps ST096 and ST097 to exact statuses and error keys", () => {
    expect(mapDbError({ code: "ST096", message: "Bad discount" })).toEqual({
      status: 400, body: { error: "invalid_line_discount", code: "ST096" }, isInternal: false,
    });
    expect(mapDbError({ code: "ST097", message: "Gift box" })).toEqual({
      status: 409, body: { error: "box_no_line_discount", code: "ST097" }, isInternal: false,
    });
  });

  it("is optional and gets no default, so a cart without one hashes as before (ST020 on a resend otherwise)", () => {
    const { lines } = PostCounterSaleBody.parse(body({}));
    expect(Object.keys(lines[0])).toEqual(["variant_id", "quantity", "charged_unit_price"]);
  });

  it("passes a percent or an amount through as typed", () => {
    const { lines } = PostCounterSaleBody.parse(body({ discount_type: "percent", discount_value: 12.5 }));
    expect(lines[0]).toMatchObject({ discount_type: "percent", discount_value: 12.5 });
    expect(PostCounterSaleBody.safeParse(body({ discount_type: "half", discount_value: 1 })).success).toBe(false);
    expect(PostCounterSaleBody.safeParse(body({ discount_type: "amount", discount_value: 0 })).success).toBe(false);
  });
});
