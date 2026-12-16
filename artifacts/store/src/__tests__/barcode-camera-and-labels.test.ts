// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { encodeBarcodeBits, encodeEan13Bits, bitsToBarRuns, isValidGs1CheckDigit } from "@/lib/barcode-svg";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  navigateSpy: vi.fn(),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/products/new", mocks.navigateSpy],
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: mocks.adminJsonSpy,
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
import { BarcodeLabelPrintDialog } from "@/components/admin/BarcodeLabelPrintDialog";
import { ProductBarcodePanel } from "@/pages/admin/product-form/ProductBarcodePanel";

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/admin/products/new");
});

afterEach(() => {
  cleanup();
});

describe("barcode-svg GS1 encoding", () => {
  it("encodes valid EAN-13 into 95 modules with GS1 guards", () => {
    const code = "4006381333931";
    expect(isValidGs1CheckDigit(code)).toBe(true);
    const bits = encodeEan13Bits(code);
    expect(bits).toHaveLength(95);
    expect(bits.startsWith("101")).toBe(true);
    expect(bits.slice(45, 50)).toBe("01010");
    expect(bits.endsWith("101")).toBe(true);
    const runs = bitsToBarRuns(bits);
    expect(runs.length).toBeGreaterThan(20);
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

describe("ProductBarcodePanel lookup and generation", () => {
  it("prefills from ?barcode= query param and notifies on external match", async () => {
    window.history.replaceState({}, "", "/admin/products/new?barcode=4006381333931");
    const onBarcodeChange = vi.fn();
    const onExternalPrefill = vi.fn();

    mocks.adminJsonSpy.mockResolvedValueOnce({
      status: "external_match",
      code: "4006381333931",
      external: {
        source: "openfoodfacts",
        title: "Dark Chocolate",
        brand: "Lindt",
        images: ["https://example.invalid/choc.jpg"],
      },
    });

    render(
      React.createElement(ProductBarcodePanel, {
        barcode: "",
        barcodeSource: "manufacturer",
        productTitle: "",
        productPrice: 0,
        productSku: "",
        hasUserEdits: false,
        onBarcodeChange,
        onCatalogMatch: vi.fn(),
        onExternalPrefill,
      }),
    );

    await waitFor(() => {
      expect(onBarcodeChange).toHaveBeenCalledWith("4006381333931", "manufacturer");
      expect(onExternalPrefill).toHaveBeenCalledWith({
        source: "openfoodfacts",
        title: "Dark Chocolate",
        brand: "Lindt",
        images: ["https://example.invalid/choc.jpg"],
      });
    });
  });

  it("shows existing product banner on manual lookup and auto-opens on scan when clean", async () => {
    const onCatalogMatch = vi.fn();
    const catalogPayload = {
      status: "found_in_catalog",
      code: "2012345678902",
      catalog: {
        product_id: "existing-prod-1",
        variant_id: "v1",
        title: "Ceramic Vase",
        sku: "VASE-1",
        barcode: "2012345678902",
        price: 25,
        image_url: null,
      },
    };
    mocks.adminJsonSpy.mockResolvedValue(catalogPayload);

    render(
      React.createElement(ProductBarcodePanel, {
        barcode: "2012345678902",
        barcodeSource: "internal",
        productTitle: "",
        productPrice: 0,
        productSku: "",
        hasUserEdits: false,
        onBarcodeChange: vi.fn(),
        onCatalogMatch,
        onExternalPrefill: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.lookupButton" }));
    const openLink = await screen.findByRole("link", { name: "Admin.Barcode.openExistingProduct" });
    expect(openLink.getAttribute("href")).toBe("/admin/products/existing-prod-1/edit");
    expect(onCatalogMatch).not.toHaveBeenCalled();

    // Scanning via camera dialog auto-navigates when the form has no user edits yet.
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.scanButton" }));
    const manualInput = await screen.findByPlaceholderText("Admin.Barcode.manualPlaceholder");
    fireEvent.change(manualInput, { target: { value: "2012345678902" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.useCode" }));
    await waitFor(() => {
      expect(onCatalogMatch).toHaveBeenCalledWith("existing-prod-1");
    });
  });

  it("generates an in-store EAN-13 via API", async () => {
    const onBarcodeChange = vi.fn();
    mocks.adminJsonSpy.mockResolvedValueOnce({ barcode: "2098765432109", source: "internal" });

    render(
      React.createElement(ProductBarcodePanel, {
        barcode: "",
        barcodeSource: "manufacturer",
        productTitle: "",
        productPrice: 0,
        productSku: "",
        hasUserEdits: false,
        onBarcodeChange,
        onCatalogMatch: vi.fn(),
        onExternalPrefill: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.generateCode" }));
    await waitFor(() => {
      expect(onBarcodeChange).toHaveBeenCalledWith("2098765432109", "internal");
    });
  });
});

describe("BarcodeLabelPrintDialog", () => {
  it("supports 40x30 and 58x40 thermal sizes and prints selected copies", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    render(
      React.createElement(BarcodeLabelPrintDialog, {
        open: true,
        onOpenChange: vi.fn(),
        items: [
          {
            product_id: "p1",
            variant_id: "v1",
            title: "Gift Box",
            variant_label: "Red",
            sku: "GB-RED",
            barcode: "2012345678902",
            price: 19.5,
            on_hand: 3,
          },
        ],
      }),
    );

    expect(screen.getByRole("radio", { name: "40 × 30 mm" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "58 × 40 mm" })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "40 × 30 mm" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.matchStock" }));

    const printBtn = await screen.findByRole("button", { name: "Admin.Barcode.printCount" });
    fireEvent.click(printBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);

    const sheet = document.getElementById("barcode-label-print-sheet");
    expect(sheet?.querySelectorAll(".barcode-thermal-page")).toHaveLength(3);
    expect(sheet?.innerHTML).toContain("size: 40mm 30mm");
    printSpy.mockRestore();
  });
});
