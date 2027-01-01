import { describe, expect, it, vi } from "vitest";
import { getImageDimensions } from "../../src/lib/asset-uploader";
import { buildFallbackIconPng, buildWsrvIconUrl, resolveStoreIconPng } from "../../src/lib/pwa-icon-png";
import { buildFallbackIconSvg, buildStoreManifest, hslToHex, pickStoreIconUrl, pickStoreName } from "../../src/lib/pwa-manifest";

describe("per-host PWA manifest & icons (#406)", () => {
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

  it("prefers https favicon_url over logo_url and rejects non-https URLs", () => {
    expect(
      pickStoreIconUrl({
        faviconUrl: "https://cdn.example.test/favicon.png",
        logoUrl: "https://cdn.example.test/logo.png",
      }),
    ).toBe("https://cdn.example.test/favicon.png");
    expect(
      pickStoreIconUrl({
        faviconUrl: "http://insecure.example.test/favicon.png",
        logoUrl: "https://cdn.example.test/logo.png",
      }),
    ).toBe("https://cdn.example.test/logo.png");
    expect(pickStoreIconUrl({ faviconUrl: null, logoUrl: null })).toBeNull();
  });

  it("builds a shop manifest with explicit 192x192 and 512x512 PNG icons and separate purposes", () => {
    const m = buildStoreManifest({
      name: "Gül Dükanı",
      logoUrl: "https://cdn.example.test/logo.png",
      themeColor: "#112233",
    });
    expect(m.name).toBe("Gül Dükanı");
    expect(m.short_name).toBe("Gül Dükanı");
    expect(m.theme_color).toBe("#112233");
    expect(m.display).toBe("standalone");
    expect(m.icons).toEqual([
      { src: "/pwa-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon-192-maskable.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa-icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
    expect(m.icons.every((i) => i.purpose !== ("any maskable" as unknown))).toBe(true);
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

  it("generates valid fallback PNGs at exact sizes for Latin, Azerbaijani, and Cyrillic initials", () => {
    for (const [name, size, maskable, opaque] of [
      ["Ətir Evi", 192, false, false],
      ["Şirniyyat", 512, true, true],
      ["Цветы", 180, false, true],
    ] as const) {
      const png = buildFallbackIconPng({ name, themeColor: "#123456", size, maskable, opaque });
      expect(getImageDimensions(png, "image/png")).toEqual({ width: size, height: size });
    }
  });

  it("builds wsrv.nl square PNG URLs and falls back cleanly when upstream fails", async () => {
    const transparentUrl = buildWsrvIconUrl("https://cdn.example.test/logo.webp", 192, { opaque: false });
    expect(transparentUrl).toContain("https://wsrv.nl/");
    expect(transparentUrl).toContain("w=192");
    expect(transparentUrl).toContain("h=192");
    expect(transparentUrl).toContain("fit=contain");
    expect(transparentUrl).toContain("output=png");
    expect(transparentUrl).not.toContain("cbg=");

    const opaqueUrl = buildWsrvIconUrl("https://cdn.example.test/logo.webp", 180, { opaque: true });
    expect(opaqueUrl).toContain("bg=ffffff");
    expect(opaqueUrl).toContain("cbg=ffffff");

    const samplePng = buildFallbackIconPng({ name: "A", themeColor: "#112233", size: 192, maskable: true, opaque: true });
    const storeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const storageOrigins = { r2PublicUrl: "https://cdn.example.test", supabaseUrl: null };
    const ownedIconUrl = `https://cdn.example.test/${storeId}/logos/logo.webp`;

    const okFetch = vi.fn(async () => new Response(samplePng, { status: 200, headers: { "Content-Type": "image/png" } }));
    const resolved = await resolveStoreIconPng(
      { storeId, name: "Gül", iconUrl: ownedIconUrl, themeColor: "#0F766E", size: 192, maskable: false, opaque: false, storageOrigins },
      okFetch,
    );
    expect(resolved.equals(samplePng)).toBe(true);
    expect(okFetch).toHaveBeenCalledTimes(1);

    const failFetch = vi.fn(async () => new Response("error", { status: 502 }));
    const fallback = await resolveStoreIconPng(
      { storeId, name: "Gül", iconUrl: ownedIconUrl, themeColor: "#0F766E", size: 192, maskable: false, opaque: false, storageOrigins },
      failFetch,
    );
    expect(getImageDimensions(fallback, "image/png")).toEqual({ width: 192, height: 192 });
  });
});
