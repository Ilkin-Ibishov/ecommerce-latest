import { describe, it, expect } from "vitest";
import { sharedStatusFor } from "../../src/lib/platform/shared-status";

describe("sharedStatusFor", () => {
  it.each([["active", "active"], ["suspended", "suspended"], ["disabled", "suspended"]])("%s -> %s", (i, o) =>
    expect(sharedStatusFor(i)).toBe(o));
  it("leaves onboarding and unknown values alone", () => {
    expect(sharedStatusFor("onboarding")).toBeNull();
    expect(sharedStatusFor("x")).toBeNull();
  });
});
