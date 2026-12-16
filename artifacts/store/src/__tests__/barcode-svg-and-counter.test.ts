// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import {
  encodeBarcodeBits,
  encodeEan13Bits,
  bitsToBarRuns,
  isValidGs1CheckDigit,
  detectBarcodeSource,
} from "@/lib/barcode-svg";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: vi.fn(),
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

vi.mock("@/lib/camera-barcode-scanner", () => ({
  startCameraBarcodeScanner: vi.fn(async () => ({
    hasTorch: false,
    setTorch: async () => false,
    stop: () => undefined,
  })),
}));

import { LookupBox } from "@/components/admin/counter/LookupBox";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("barcode-svg GS1 encoding", () => {
  it("encodes valid EAN-13 into 95 modules with GS1 guards and detects internal prefix", () => {
    const code = "4006381333931";
    expect(isValidGs1CheckDigit(code)).toBe(true);
    expect(detectBarcodeSource(code)).toBe("manufacturer");
    expect(detectBarcodeSource("2012345678903")).toBe("internal");
    const bits = encodeEan13Bits(code);
    expect(bits).toHaveLength(95);
    expect(bits.startsWith("101")).toBe(true);
    expect(bits.slice(45, 50)).toBe("01010");
    expect(bits.endsWith("101")).toBe(true);
    expect(bitsToBarRuns(bits).length).toBeGreaterThan(20);
  });

  it("encodes EAN-8 (67 modules) and falls back to Code 128B for custom SKUs", () => {
    const ean8 = encodeBarcodeBits("96385074");
    expect(ean8.format).toBe("ean8");
    expect(ean8.bits).toHaveLength(67);

    const custom = encodeBarcodeBits("GIFT-BOX-01");
    expect(custom.format).toBe("code128");
    expect(custom.bits.startsWith("11010010000")).toBe(true);
  });
});

describe("Counter LookupBox camera & unknown barcode CTA", () => {
  it("shows Create product link for owner/admin when barcode is not found, hides it for seller", async () => {
    mocks.adminFetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ matched_by: "search", items: [] }),
    });

    const { rerender } = render(
      React.createElement(LookupBox, { onResults: vi.fn(), canCreateProduct: true }),
    );
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "4006381333931" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const createLink = await screen.findByRole("link", { name: "Admin.Barcode.createWithBarcode" });
    expect(createLink.getAttribute("href")).toBe("/admin/products/new?barcode=4006381333931");

    // Multi-word product name search does not treat plain words as a barcode.
    fireEvent.change(input, { target: { value: "qəhvə fincanı" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "Admin.Barcode.createWithBarcode" })).toBeNull();
    });

    fireEvent.change(input, { target: { value: "4006381333931" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("link", { name: "Admin.Barcode.createWithBarcode" });

    rerender(React.createElement(LookupBox, { onResults: vi.fn(), canCreateProduct: false }));
    expect(screen.queryByRole("link", { name: "Admin.Barcode.createWithBarcode" })).toBeNull();
  });

  it("submits manual code from camera scanner dialog and adds matched product", async () => {
    const onResults = vi.fn();
    const matchedItem = {
      variant_id: "v1", product_id: "p1", sku: "SKU1", title: "Gift Mug",
      image: null, options: [], price: 12, on_hand: 5, available: 5,
      reserved_quantity: 0, reservations: [], pack_quantity: 1,
    };
    mocks.adminFetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ matched_by: "barcode", items: [matchedItem] }),
    });

    render(React.createElement(LookupBox, { onResults, canCreateProduct: true }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.scanButton" }));

    const manualInput = await screen.findByPlaceholderText("Admin.Barcode.manualPlaceholder");
    fireEvent.change(manualInput, { target: { value: "4006381333931" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.useCode" }));

    await waitFor(() => {
      expect(onResults).toHaveBeenCalledWith([matchedItem]);
    });
  });
});
