import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { classifyHost, ownDomainApex, pairTarget } from "../lib/host-store";
import config from "../../landing/platform-config.json";

describe("classifyHost", () => {
  const d = "satio.example";
  it("treats apex, www, localhost, vercel.app and IPs as platform", () => {
    for (const h of [d, `www.${d}`, "localhost", "127.0.0.1", "ecommerce-latest-six.vercel.app", "evil-satio.example"]) {
      expect(classifyHost(h, d).kind).toBe("platform");
    }
  });
  it("treats <slug>.<domain> as a store host, case-insensitive", () => {
    expect(classifyHost("My-Shop.Satio.example", d)).toEqual({ kind: "store", hostname: "my-shop.satio.example" });
  });
  it("rejects nested and malformed labels", () => {
    expect(classifyHost("a.b.satio.example", d).kind).toBe("platform");
    expect(classifyHost("-x-.satio.example", d).kind).toBe("platform");
  });
});

describe("vercel.json host rule", () => {
  it("redirects / to the landing only on hosts that match the platform domain", () => {
    const v = JSON.parse(readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8"));
    const landing = v.redirects.find((r: { destination: string }) => r.destination === "/landing/");
    const value: string = landing.has[0].value;
    const re = new RegExp(`^(${value})$`);
    const dom = config.domain;
    expect(re.test(dom)).toBe(true);
    expect(re.test(`www.${dom}`)).toBe(true);
    expect(re.test(`my-shop.${dom}`)).toBe(false);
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
