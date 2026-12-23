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

vi.mock("wouter");

vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetchSpy, adminJson: adminJsonOver(mocks.adminFetchSpy) };
});

vi.mock("@/lib/i18n/context");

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

  it("does not offer Create product while the barcode is still being typed, only after Enter", async () => {
    mocks.adminFetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ matched_by: "search", items: [] }),
    });

    render(React.createElement(LookupBox, { onResults: vi.fn(), canCreateProduct: true }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "400638" } });

    await screen.findByText(/Admin\.Counter\.notFound/);
    expect(screen.queryByRole("link", { name: "Admin.Barcode.createWithBarcode" })).toBeNull();

    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("link", { name: "Admin.Barcode.createWithBarcode" });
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

  const mug = {
    variant_id: "v1", product_id: "p1", sku: "SKU1", title: "Gift Mug",
    image: null, options: [], price: 12, on_hand: 5, available: 5,
    reserved_quantity: 0, reservations: [], pack_quantity: 1,
  };
  const pause = () => new Promise((r) => setTimeout(r, 450));

  it("lists matches while typing without Enter, and adds one only when it is tapped", async () => {
    const onResults = vi.fn();
    mocks.adminFetchSpy.mockResolvedValue({ ok: true, json: async () => ({ matched_by: "search", items: [mug] }) });
    render(React.createElement(LookupBox, { onResults }));
    const input = screen.getByPlaceholderText<HTMLInputElement>("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "mu" } });
    fireEvent.change(input, { target: { value: "mug" } });

    const match = await screen.findByRole("button", { name: /Gift Mug/ });
    // One address for every search, so the browser asks the API's permission once.
    expect(mocks.adminFetchSpy).toHaveBeenCalledExactlyOnceWith("/api/admin/counter/lookup", { method: "POST", body: '{"q":"mug"}' });
    expect(onResults).not.toHaveBeenCalled();

    fireEvent.click(match);
    expect(onResults).toHaveBeenCalledExactlyOnceWith([mug]);
    expect(input.value).toBe("");
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
  });

  it("says not found while typing, without Enter", async () => {
    mocks.adminFetchSpy.mockResolvedValue({ ok: true, json: async () => ({ matched_by: "search", items: [] }) });
    render(React.createElement(LookupBox, { onResults: vi.fn() }));
    fireEvent.change(screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder"), { target: { value: "zzz" } });
    expect(await screen.findByText(/Admin\.Counter\.notFound/)).toBeTruthy();
    expect(screen.queryByText("Admin.Counter.searching")).toBeNull();
  });

  it("says it is searching from the second letter until the answer, also after Enter and after a failure", async () => {
    let land = (_: unknown) => {};
    mocks.adminFetchSpy.mockImplementation(() => new Promise((r) => { land = r; }));
    render(React.createElement(LookupBox, { onResults: vi.fn() }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "m" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(input, { target: { value: "mu" } });
    expect(screen.getByRole("status").textContent).toBe("Admin.Counter.searching");
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(1));
    land({ ok: false });
    await screen.findByText(/Admin\.Counter\.lookupFailed/);
    expect(screen.queryByText("Admin.Counter.searching")).toBeNull();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("status").textContent).toBe("Admin.Counter.searching");
    land({ ok: true, json: async () => ({ matched_by: "search", items: [mug] }) });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("keeps the older list in view but out of reach until the newest text is answered", async () => {
    const answer = (items: unknown[]) => ({ ok: true, json: async () => ({ matched_by: "search", items }) });
    let land = (_: unknown) => {};
    mocks.adminFetchSpy.mockResolvedValueOnce(answer([mug])).mockImplementationOnce(() => new Promise((r) => { land = r; }));
    render(React.createElement(LookupBox, { onResults: vi.fn() }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "mug" } });
    const old = await screen.findByRole("button", { name: /Gift Mug/ });
    expect(old.closest("[inert]")).toBeNull();

    fireEvent.change(input, { target: { value: "cup" } });
    expect(old.isConnected).toBe(true);
    expect(old.closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(2));
    land(answer([{ ...mug, variant_id: "v2", title: "Tea Cup" }]));
    const fresh = await screen.findByRole("button", { name: /Tea Cup/ });
    expect(fresh.closest("[inert]")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
  });

  it("clearing the box ends the search and drops its late answer", async () => {
    let land = (_: unknown) => {};
    mocks.adminFetchSpy.mockImplementation(() => new Promise((r) => { land = r; }));
    render(React.createElement(LookupBox, { onResults: vi.fn() }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "mug" } });
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    land({ ok: true, json: async () => ({ matched_by: "search", items: [mug] }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
  });

  it("a scan (fast typing and Enter) sends one lookup, adds once and leaves no list behind", async () => {
    const onResults = vi.fn();
    mocks.adminFetchSpy.mockResolvedValue({ ok: true, json: async () => ({ matched_by: "barcode", items: [mug] }) });
    render(React.createElement(LookupBox, { onResults }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "4006381333931" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await pause();
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(1);
    expect(onResults).toHaveBeenCalledExactlyOnceWith([mug]);
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
  });

  it("offers no list while an Enter lookup is in flight, so a product is not added twice", async () => {
    const onResults = vi.fn();
    const answer = { ok: true, json: async () => ({ matched_by: "search", items: [mug] }) };
    let land = (_: typeof answer) => {};
    mocks.adminFetchSpy.mockReturnValueOnce(new Promise((r) => { land = r; })).mockResolvedValue(answer);
    render(React.createElement(LookupBox, { onResults }));
    const input = screen.getByPlaceholderText("Admin.Counter.lookupPlaceholder");
    fireEvent.change(input, { target: { value: "mug" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "mug g" } });
    await pause();
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
    land(answer);
    await waitFor(() => expect(onResults).toHaveBeenCalledExactlyOnceWith([mug]));
    await pause();
    expect(screen.queryByRole("button", { name: /Gift Mug/ })).toBeNull();
  });
});
