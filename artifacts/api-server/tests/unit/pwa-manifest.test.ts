import { describe, expect, it } from "vitest";
import { buildFallbackIconSvg, buildStoreManifest, hslToHex, pickStoreName } from "../../src/lib/pwa-manifest";

describe("per-host PWA manifest & fallback icon (#406)", () => {
  it("converts HSL strings from site_settings to hex and falls back on invalid input", () => {
    expect(hslToHex("175 77% 26%")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(hslToHex("invalid")).toBe("#0F766E");
    expect(hslToHex(null)).toBe("#0F766E");
  });

  it("picks the store name in az -> ru -> en order with slug fallback", () => {
    expect(pickStoreName({ az: "Gül Dükanı", ru: "Цветы", en: "Flowers" }, "gul")).toBe("Gül Dükanı");
    expect(pickStoreName({ az: "", ru: "Цветы", en: "Flowers" }, "gul")).toBe("Цветы");
    expect(pickStoreName({}, "my-shop")).toBe("my-shop");
  });

  it("builds a shop manifest with the shop logo and separate any/maskable purposes", () => {
    const m = buildStoreManifest({
      name: "Gül Dükanı",
      logoUrl: "https://cdn.example.test/logo.png",
      themeColor: "#112233",
    });
    expect(m.name).toBe("Gül Dükanı");
    expect(m.short_name).toBe("Gül Dükanı");
    expect(m.theme_color).toBe("#112233");
    expect(m.display).toBe("standalone");
    expect(m.icons.some((i) => i.src === "https://cdn.example.test/logo.png" && i.purpose === "any")).toBe(true);
    expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
    expect(m.icons.every((i) => i.purpose !== "any maskable")).toBe(true);
  });

  it("uses generated fallback SVG icon when shop has no logo", () => {
    const m = buildStoreManifest({
      name: "Test Mağaza",
      logoUrl: null,
      themeColor: "#0F766E",
    });
    expect(m.icons).toEqual([
      { src: "/pwa-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/pwa-icon.svg?maskable=1", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ]);
  });

  it("escapes special characters in the fallback SVG icon", () => {
    const svg = buildFallbackIconSvg({ name: "<script>", themeColor: "#0F766E", maskable: false });
    expect(svg).toContain("<svg");
    expect(svg).toContain("&lt;");
    expect(svg).not.toContain("<script>");
    const maskableSvg = buildFallbackIconSvg({ name: "Gül", themeColor: "#0F766E", maskable: true });
    expect(maskableSvg).toContain(">G<");
    expect(maskableSvg).not.toContain("rx=");
  });
});
