import { describe, it, expect, vi } from "vitest";
import { checkTxt, hostnameProblem, normalizeHostname, txtRecordName } from "../../src/lib/custom-domain";

describe("custom domain rules", () => {
  it("normalizes input", () => {
    expect(normalizeHostname("  Shop.Example.COM. ")).toBe("shop.example.com");
    expect(normalizeHostname(5)).toBe("");
  });
  it.each(["shop.example.com", "example.az", "a-b.example.co.uk"])("accepts %s", (h) =>
    expect(hostnameProblem(h, "ilk-electronics.xyz")).toBeNull());
  it.each(["localhost", "1.2.3.4", "-a.com", "a..com", "https://a.com", "a.com/x"])("rejects %s", (h) =>
    expect(hostnameProblem(h)).toBe("invalid"));
  it("refuses platform and provider hosts", () => {
    expect(hostnameProblem("ilk-electronics.xyz", "ilk-electronics.xyz")).toBe("platform_domain");
    expect(hostnameProblem("x.ilk-electronics.xyz", "ilk-electronics.xyz")).toBe("platform_domain");
    expect(hostnameProblem("x.vercel.app")).toBe("reserved_host");
    expect(hostnameProblem("satio-storefront.ilkin.workers.dev")).toBe("reserved_host");
    expect(hostnameProblem("x.pages.dev")).toBe("reserved_host");
  });
});

describe("checkTxt", () => {
  it("matches the token across chunked TXT records", async () => {
    const resolve = vi.fn().mockResolvedValue([["other"], ["ab", "cd"]]);
    expect(await checkTxt("a.com", "abcd", resolve)).toBe(true);
    expect(resolve).toHaveBeenCalledWith(txtRecordName("a.com"));
  });
  it("is false for a wrong token or a DNS error", async () => {
    expect(await checkTxt("a.com", "x", vi.fn().mockResolvedValue([["y"]]))).toBe(false);
    expect(await checkTxt("a.com", "x", vi.fn().mockRejectedValue(new Error("ENOTFOUND")))).toBe(false);
  });
});
