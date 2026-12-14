import { describe, expect, it } from "vitest";
import { pickStoreName } from "../../src/lib/platform/plan-invoices";

// Platform Plan payments page (design note platform-plan-payments): the invoice list carries the shop's
// display name from site_settings.store_name so the platform owner can match a transfer to a shop.
describe("pickStoreName", () => {
  it("takes az first, then en, then ru", () => {
    expect(pickStoreName({ az: "Gül", en: "Rose", ru: "Роза" })).toBe("Gül");
    expect(pickStoreName({ az: "", en: "Rose", ru: "Роза" })).toBe("Rose");
    expect(pickStoreName({ az: "  ", en: "", ru: "Роза" })).toBe("Роза");
  });

  it("returns null for blank or malformed values", () => {
    expect(pickStoreName({ az: "", en: "", ru: "" })).toBeNull();
    expect(pickStoreName(null)).toBeNull();
    expect(pickStoreName("Gül")).toBeNull();
    expect(pickStoreName({ az: 5 })).toBeNull();
  });

  it("trims the name", () => {
    expect(pickStoreName({ az: "  Gül  " })).toBe("Gül");
  });
});
