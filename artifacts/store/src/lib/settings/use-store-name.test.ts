import { describe, it, expect } from "vitest";
import { pickStoreName } from "./use-store-name";

describe("pickStoreName", () => {
  it("uses the locale name when set", () => {
    expect(pickStoreName({ az: "A", ru: "R", en: "E" }, "ru")).toBe("R");
  });
  it("falls back to az, then to the fallback", () => {
    expect(pickStoreName({ az: "A", ru: " ", en: "" }, "ru")).toBe("A");
    expect(pickStoreName({ az: "", ru: "", en: "" }, "en")).toBe("Store");
    expect(pickStoreName(undefined, "en", "X")).toBe("X");
  });
  it("accepts a plain string", () => {
    expect(pickStoreName("Shop", "az")).toBe("Shop");
  });
});
