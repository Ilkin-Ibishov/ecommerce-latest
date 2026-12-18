import { describe, it, expect } from "vitest";
import { isAllowedOrigin } from "../../src/lib/origin";

const allowed = ["https://ecommerce-latest-six.vercel.app"];

describe("isAllowedOrigin", () => {
  it("allows listed origins and requests without Origin", () => {
    expect(isAllowedOrigin(allowed[0], allowed, undefined)).toBe(true);
    expect(isAllowedOrigin(undefined, allowed, undefined)).toBe(true);
  });
  it("allows https subdomains of the platform domain", () => {
    expect(isAllowedOrigin("https://my-shop.example.az", allowed, "example.az")).toBe(true);
  });
  it("rejects look-alikes, http, ports and nested labels", () => {
    expect(isAllowedOrigin("https://my-shop.example.az.evil.com", allowed, "example.az")).toBe(false);
    expect(isAllowedOrigin("https://evilexample.az", allowed, "example.az")).toBe(false);
    expect(isAllowedOrigin("http://my-shop.example.az", allowed, "example.az")).toBe(false);
    expect(isAllowedOrigin("https://my-shop.example.az:8443", allowed, "example.az")).toBe(false);
    expect(isAllowedOrigin("https://a.b.example.az", allowed, "example.az")).toBe(false);
  });
  it("rejects unknown origins when no platform domain is set", () => {
    expect(isAllowedOrigin("https://x.example.az", allowed, undefined)).toBe(false);
  });
});
