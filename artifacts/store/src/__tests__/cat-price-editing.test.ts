// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { PriceCell } from "@/components/admin/PriceCell";
import { BulkPriceModal } from "@/components/admin/BulkPriceModal";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CAT-002 UI: PriceCell and BulkPriceModal", () => {
  it("PriceCell sends PATCH /admin/products/:id/price and calls onSaved on success", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ success: true, price: 49.99 }, 200));
    const onSaved = vi.fn();

    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "49.99" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith("p-1", 49.99);
    });
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/p-1/price"),
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ price: 49.99 }),
      }),
    );
  });

  it("PriceCell shows error and reverts without calling onSaved when save fails", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "Price update failed" }, 500));
    const onSaved = vi.fn();

    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "99.5" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Price update failed");
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "30.00" })).toBeTruthy();
  });

  it("PriceCell ignores Enter during IME composition", () => {
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "45" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("BulkPriceModal calls /price for each product and stays open reporting failures", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 25 }, 200))
      .mockResolvedValueOnce(jsonResponse({ error: "Product not found" }, 404));

    const onClose = vi.fn();
    const onComplete = vi.fn();

    render(
      React.createElement(BulkPriceModal, {
        open: true,
        onClose,
        onComplete,
        selectedProducts: [
          { id: "p-1", price: 100 },
          { id: "p-2", price: 50 },
        ],
      }),
    );

    const fixedRadio = screen.getByLabelText("Admin.BulkPriceModal.fixedPrice");
    fireEvent.click(fixedRadio);
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("p-2");
    expect(alert.textContent).toContain("Product not found");
    expect(onClose).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/p-1/price"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 25 }) }),
    );
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/p-2/price"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 25 }) }),
    );
  });

  it("BulkPriceModal closes and clears when every selected product succeeds", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 80 }, 200))
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 40 }, 200));

    const onClose = vi.fn();
    const onComplete = vi.fn();

    render(
      React.createElement(BulkPriceModal, {
        open: true,
        onClose,
        onComplete,
        selectedProducts: [
          { id: "p-1", price: 100 },
          { id: "p-2", price: 50 },
        ],
      }),
    );

    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("/admin/products/p-1/price"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 80 }) }),
    );
    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("/admin/products/p-2/price"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 40 }) }),
    );
  });
});
