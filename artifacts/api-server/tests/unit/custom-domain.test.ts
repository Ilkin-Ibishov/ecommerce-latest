import { describe, it, expect, vi } from "vitest";
import { checkTxt, hostnameProblem, normalizeHostname, txtRecordName, vercelAddDomain, vercelMisconfigured } from "../../src/lib/custom-domain";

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

describe("vercel client", () => {
  const cfg = { token: "t", projectId: "p" };
  const res = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response;
  it("adds a domain and treats already-in-project as success", async () => {
    expect(await vercelAddDomain(cfg, "a.com", vi.fn().mockResolvedValue(res(200)))).toBe(true);
    expect(await vercelAddDomain(cfg, "a.com", vi.fn().mockResolvedValue(res(409, { error: { code: "domain_already_in_project" } })))).toBe(true);
    expect(await vercelAddDomain(cfg, "a.com", vi.fn().mockResolvedValue(res(409, { error: { code: "domain_taken" } })))).toBe(false);
  });
  it("reports misconfigured state and null on error", async () => {
    expect(await vercelMisconfigured(cfg, "a.com", vi.fn().mockResolvedValue(res(200, { misconfigured: true })))).toBe(true);
    expect(await vercelMisconfigured(cfg, "a.com", vi.fn().mockResolvedValue(res(500)))).toBe(null);
  });
});
