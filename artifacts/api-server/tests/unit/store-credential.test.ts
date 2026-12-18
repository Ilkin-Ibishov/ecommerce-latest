import { describe, it, expect } from "vitest";
import { deriveStoreCredential } from "../../src/lib/platform/store-credential";

describe("deriveStoreCredential", () => {
  it("is stable per store and differs between stores and masters", () => {
    const a = deriveStoreCredential("store-a", "m1");
    expect(a).toBe(deriveStoreCredential("store-a", "m1"));
    expect(a).not.toBe(deriveStoreCredential("store-b", "m1"));
    expect(a).not.toBe(deriveStoreCredential("store-a", "m2"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("is null without a master, so the legacy secret applies", () => {
    expect(deriveStoreCredential("store-a", "")).toBeNull();
    expect(deriveStoreCredential("", "m1")).toBeNull();
  });
});
