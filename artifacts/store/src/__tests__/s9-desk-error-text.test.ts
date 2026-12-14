import { describe, it, expect } from "vitest";
import { deskErrorText } from "@/pages/admin/order-detail/constants";

// S9 audit finding 4: a short-stock refusal names the short goods; a paused store says so.
const texts: Record<string, string> = {
  "Admin.OrderDesk.err_insufficient_available_stock": "Not enough free.",
  "Admin.OrderDesk.shortLine": "{title}: needs {needed}, {available} free",
  "Admin.OrderDesk.err_store_paused": "Paused.",
  "Admin.Common.error": "Error",
};
const t = (key: string) => texts[key] ?? key;

describe("deskErrorText", () => {
  it("lists every short line", () => {
    expect(deskErrorText(t, { error: "insufficient_available_stock", items: [
      { title: "Cup (C-1)", needed: 3, available: 1 },
      { title: "Plate", needed: 2, available: 0 },
    ] })).toBe("Not enough free. Cup (C-1): needs 3, 1 free; Plate: needs 2, 0 free.");
  });

  it("says a paused store is paused and falls back to the plain message", () => {
    expect(deskErrorText(t, { error: "Store paused", reason: "store_paused" })).toBe("Paused.");
    expect(deskErrorText(t, { error: "insufficient_available_stock" })).toBe("Not enough free.");
    expect(deskErrorText(t, null)).toBe("Error");
  });
});
