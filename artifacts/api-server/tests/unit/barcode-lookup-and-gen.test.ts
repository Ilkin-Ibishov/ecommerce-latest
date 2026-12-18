import { describe, it, expect, vi, afterEach } from "vitest";
import {
  generateInStoreEan13,
  isInStoreEan13,
  lookupOpenDatabases,
  validateBarcode,
} from "../../src/lib/barcode-lookup";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("in-store EAN-13 generator (#411)", () => {
  it("generates valid 13-digit GS1 barcodes in prefixes 20-29", () => {
    for (const prefix of ["20", "25", "29"]) {
      const code = generateInStoreEan13(prefix);
      expect(code).toMatch(new RegExp(`^${prefix}\\d{11}$`));
      expect(validateBarcode(code)).toBe(true);
      expect(isInStoreEan13(code)).toBe(true);
    }
  });

  it("rejects non-20..29 prefixes in isInStoreEan13", () => {
    expect(isInStoreEan13("4006381333931")).toBe(false);
  });
});

describe("lookupOpenDatabases (#411)", () => {
  it("returns Open Food Facts hit without consuming UPCitemdb quota", async () => {
    const canUseUpcItemDb = vi.fn(async () => true);
    const onUpcItemDbUsed = vi.fn(async () => undefined);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("world.openfoodfacts.org")) {
        return new Response(
          JSON.stringify({
            status: 1,
            product: {
              product_name: "Hazelnut Chocolate",
              brands: "Ferrero, Kinder",
              image_front_url: "https://images.openfoodfacts.org/test.jpg",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ status: 0 }), { status: 200 });
    });

    const match = await lookupOpenDatabases("4006381333931", {
      canUseUpcItemDb,
      onUpcItemDbUsed,
    });

    expect(match).toEqual({
      source: "openfoodfacts",
      title: "Hazelnut Chocolate",
      brand: "Ferrero",
      images: ["https://images.openfoodfacts.org/test.jpg"],
    });
    expect(canUseUpcItemDb).not.toHaveBeenCalled();
    expect(onUpcItemDbUsed).not.toHaveBeenCalled();
  });

  it("falls back to UPCitemdb when Open Facts returns no match, and never throws on network error", async () => {
    const canUseUpcItemDb = vi.fn(async () => true);
    const onUpcItemDbUsed = vi.fn(async () => undefined);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("api.upcitemdb.com")) {
        return new Response(
          JSON.stringify({
            code: "OK",
            total: 1,
            offset: 0,
            items: [{ ean: "4006381333931", title: "Faber-Castell Pen", brand: "Faber", images: ["https://cdn.example.com/pen.jpg"] }],
          }),
          { status: 200 },
        );
      }
      throw new Error("timeout");
    });

    const match = await lookupOpenDatabases("4006381333931", {
      canUseUpcItemDb,
      onUpcItemDbUsed,
    });

    expect(match).toEqual({
      source: "upcitemdb",
      title: "Faber-Castell Pen",
      brand: "Faber",
      images: ["https://cdn.example.com/pen.jpg"],
    });
    expect(onUpcItemDbUsed).toHaveBeenCalledTimes(1);
  });
});
