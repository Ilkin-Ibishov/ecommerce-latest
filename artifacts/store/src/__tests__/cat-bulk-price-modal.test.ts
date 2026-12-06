// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { BulkPriceModal } from "@/components/admin/BulkPriceModal";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), t: (k: string) => k }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: mocks.t, locale: "en" }) }));

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CAT-002 UI: BulkPriceModal partial failure, retry, and validation", () => {
  it("does not call onComplete on partial failure, preserves 1 / 2 failed, and retries only failed item", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 25 }, 200))
      .mockResolvedValueOnce(jsonResponse({ error: "Product not found" }, 404))
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 25 }, 200));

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

    fireEvent.click(screen.getByLabelText("Admin.BulkPriceModal.fixedPrice"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("1 / 2 failed:");
    expect(alert.textContent).toContain("p-2");
    expect(onComplete).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Retry targets only p-2 and completes on success
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(3);
    expect(String(mocks.adminFetchSpy.mock.calls[2][0])).toContain("/admin/products/p-2/price");
  });

  it("refreshes via onComplete when cancelling after a partial success", async () => {
    mocks.adminFetchSpy
      .mockResolvedValueOnce(jsonResponse({ success: true, price: 25 }, 200))
      .mockResolvedValueOnce(jsonResponse({ error: "Fail" }, 500));

    const onClose = vi.fn();
    const onComplete = vi.fn();
    render(
      React.createElement(BulkPriceModal, {
        open: true,
        onClose,
        onComplete,
        selectedProducts: [{ id: "p-1", price: 100 }, { id: "p-2", price: 50 }],
      }),
    );

    fireEvent.click(screen.getByLabelText("Admin.BulkPriceModal.fixedPrice"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.cancel" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("rejects negative values and >= 100% or <= 0% discounts visibly without calling adminFetch", async () => {
    render(
      React.createElement(BulkPriceModal, {
        open: true,
        onClose: vi.fn(),
        onComplete: vi.fn(),
        selectedProducts: [{ id: "p-1", price: 100 }],
      }),
    );

    const input = screen.getByRole("spinbutton");
    const apply = screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" });

    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toMatch(/greater than 0 and less than 100/i);

    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toMatch(/greater than 0 and less than 100/i);

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toMatch(/greater than 0 and less than 100/i);

    fireEvent.change(input, { target: { value: "-5" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toMatch(/non-negative/i);

    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
  });

  it("closes and calls onComplete when every selected product succeeds", async () => {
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
        selectedProducts: [{ id: "p-1", price: 100 }, { id: "p-2", price: 50 }],
      }),
    );

    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.BulkPriceModal.apply" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("/admin/products/p-1/price"),
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ price: 80, original_price: 100, is_on_sale: true }),
      }),
    );
  });
});
