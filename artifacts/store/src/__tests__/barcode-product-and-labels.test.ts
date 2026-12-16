// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminJsonSpy: vi.fn(),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: vi.fn(),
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

import { BarcodeLabelPrintDialog } from "@/components/admin/BarcodeLabelPrintDialog";
import { ProductBarcodePanel } from "@/pages/admin/product-form/ProductBarcodePanel";

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/admin/products/new");
});

afterEach(() => cleanup());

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
    mocks.adminJsonSpy.mockResolvedValue({
      status: "found_in_catalog",
      code: "2012345678903",
      catalog: {
        product_id: "existing-prod-1",
        variant_id: "v1",
        title: "Ceramic Vase",
        sku: "VASE-1",
        barcode: "2012345678903",
        price: 25,
        image_url: null,
      },
    });

    render(
      React.createElement(ProductBarcodePanel, {
        barcode: "2012345678903",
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

    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.scanButton" }));
    const manualInput = await screen.findByPlaceholderText("Admin.Barcode.manualPlaceholder");
    fireEvent.change(manualInput, { target: { value: "2012345678903" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Barcode.useCode" }));
    await waitFor(() => expect(onCatalogMatch).toHaveBeenCalledWith("existing-prod-1", null));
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
    await waitFor(() => expect(onBarcodeChange).toHaveBeenCalledWith("2098765432109", "internal"));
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
            barcode: "2012345678903",
            price: 19.5,
            on_hand: 3,
          },
        ],
      }),
    );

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
