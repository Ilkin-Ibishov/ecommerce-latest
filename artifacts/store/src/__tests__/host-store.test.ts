import { describe, it, expect } from "vitest";
import { classifyHost, isOwnDomainHost, legacyFirstStoreHosts, ownDomainApex, pairTarget } from "../lib/host-store";

describe("classifyHost", () => {
  const d = "satio.example";
  it("treats apex, www, localhost, preview hosts and IPs as platform", () => {
    for (const h of [d, `www.${d}`, "localhost", "127.0.0.1", "app.workers.dev", "app.pages.dev", "app.vercel.app"]) {
      expect(classifyHost(h, d, []).kind).toBe("platform");
    }
  });
  it("treats <slug>.<domain> as a store host, case-insensitive", () => {
    expect(classifyHost("My-Shop.Satio.example", d, [])).toEqual({ kind: "store", hostname: "my-shop.satio.example" });
  });
  it("treats a shop's own domain and its www as a store host (#634)", () => {
    expect(classifyHost("gulnar.az", d, [])).toEqual({ kind: "store", hostname: "gulnar.az" });
    expect(classifyHost("WWW.Gulnar.AZ", d, [])).toEqual({ kind: "store", hostname: "www.gulnar.az" });
    expect(classifyHost("evil-satio.example", d, [])).toEqual({ kind: "store", hostname: "evil-satio.example" });
  });
  it("keeps LEGACY_FIRST_STORE_HOSTS on the platform path (#634)", () => {
    const legacy = legacyFirstStoreHosts(" Old.Example.App , legacy.az , ");
    expect(legacy).toEqual(["old.example.app", "legacy.az"]);
    expect(classifyHost("old.example.app", d, legacy)).toEqual({ kind: "platform" });
    expect(classifyHost("LEGACY.AZ", d, legacy)).toEqual({ kind: "platform" });
    expect(isOwnDomainHost("old.example.app", d, legacy)).toBe(false);
    expect(classifyHost("gulnar.az", d, legacy)).toEqual({ kind: "store", hostname: "gulnar.az" });
  });
  it("rejects nested and malformed labels", () => {
    expect(classifyHost("a.b.satio.example", d, []).kind).toBe("platform");
    expect(classifyHost("-x-.satio.example", d, []).kind).toBe("platform");
  });
});

describe("ownDomainApex (#415)", () => {
  const d = "satio.example";
  it("moves www of an own domain to the apex", () => {
    expect(ownDomainApex("www.gulnar.az", d)).toBe("gulnar.az");
    expect(ownDomainApex("WWW.Shop.Co.Uk", d)).toBe("shop.co.uk");
  });
  it("leaves the platform, its subdomains, provider hosts and plain hosts alone", () => {
    for (const h of [`www.${d}`, `www.gul.${d}`, "www.x.vercel.app", "www.x.workers.dev", "gulnar.az", "localhost", "www.localhost"]) {
      expect(ownDomainApex(h, d)).toBeNull();
    }
  });
});

describe("pairTarget (#415 www fallback)", () => {
  const d = "satio.example";
  it("moves to the primary half of the pair, or to the apex when www has no store", () => {
    expect(pairTarget("gulnar.az", { primary_origin: "https://www.gulnar.az" }, d)).toBe("www.gulnar.az");
    expect(pairTarget("www.gulnar.az", { primary_origin: "https://gulnar.az" }, d)).toBe("gulnar.az");
    expect(pairTarget("www.gulnar.az", "missing", d)).toBe("gulnar.az");
  });
  it("stays on the primary half, on an API failure, and off own domains", () => {
    expect(pairTarget("www.gulnar.az", { primary_origin: "https://www.gulnar.az" }, d)).toBeNull();
    expect(pairTarget("www.gulnar.az", null, d)).toBeNull();
    expect(pairTarget("gulnar.az", "missing", d)).toBeNull();
    expect(pairTarget(`gul.${d}`, { primary_origin: "https://gulnar.az" }, d)).toBeNull();
    expect(pairTarget("gulnar.az", { primary_origin: "https://other.az" }, d)).toBeNull();
  });
});
