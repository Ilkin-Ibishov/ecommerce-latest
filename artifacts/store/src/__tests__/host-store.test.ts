import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { classifyHost } from "../lib/host-store";
import config from "../../landing/platform-config.json";

describe("classifyHost", () => {
  const d = "shopnova.example";
  it("treats apex, www, localhost, vercel.app and IPs as platform", () => {
    for (const h of [d, `www.${d}`, "localhost", "127.0.0.1", "ecommerce-latest-six.vercel.app", "evil-shopnova.example"]) {
      expect(classifyHost(h, d).kind).toBe("platform");
    }
  });
  it("treats <slug>.<domain> as a store host, case-insensitive", () => {
    expect(classifyHost("My-Shop.ShopNova.example", d)).toEqual({ kind: "store", hostname: "my-shop.shopnova.example" });
  });
  it("rejects nested and malformed labels", () => {
    expect(classifyHost("a.b.shopnova.example", d).kind).toBe("platform");
    expect(classifyHost("-x-.shopnova.example", d).kind).toBe("platform");
  });
});

describe("vercel.json host rule", () => {
  it("serves the landing only on hosts that match the platform domain", () => {
    const v = JSON.parse(readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8"));
    const landing = v.rewrites.find((r: { destination: string }) => r.destination === "/landing/index.html");
    const value: string = landing.has[0].value;
    const re = new RegExp(`^(${value})$`);
    const dom = config.domain;
    expect(re.test(dom)).toBe(true);
    expect(re.test(`www.${dom}`)).toBe(true);
    expect(re.test(`my-shop.${dom}`)).toBe(false);
  });
});
