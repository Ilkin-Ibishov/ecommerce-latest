import { describe, it, expect } from "vitest";
import { getCanonicalOrigin, setCanonicalOrigin } from "@/lib/store-context";

describe("canonical origin from the store's primary domain (custom-domains item 5)", () => {
  it("is empty until the host lookup gives one, then keeps a plain https origin", () => {
    expect(getCanonicalOrigin()).toBeNull();
    setCanonicalOrigin("https://Gulnar.az");
    expect(getCanonicalOrigin()).toBe("https://gulnar.az");
  });

  it("ignores anything that is not a plain https origin", () => {
    setCanonicalOrigin("https://gulnar.az");
    for (const bad of ["http://evil.az", "https://evil.az/path", "javascript:alert(1)", "https://a.az@evil.az", 42, null]) {
      setCanonicalOrigin(bad);
      expect(getCanonicalOrigin()).toBe("https://gulnar.az");
    }
  });
});
