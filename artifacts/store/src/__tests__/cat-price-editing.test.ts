// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { PriceCell } from "@/components/admin/PriceCell";
import { jsonResponse } from "@/__tests__/helpers/http";
import { formatAzn } from "@/lib/format-money";

vi.mock("@/lib/i18n/context", async () => {
  // The admin UI runs in English by default: render the real English dictionary.
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), toastSpy: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toastSpy }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CAT-002 UI: PriceCell", () => {
  it("sends PATCH /admin/products/:id/price and calls onSaved on success", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ success: true, price: 49.99 }, 200));
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "49.99" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-1", 49.99));
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/p-1/price"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ price: 49.99 }) }),
    );
    expect(mocks.toastSpy).toHaveBeenCalledWith({
      title: `Price updated: ${formatAzn(49.99)}`,
    });
  });

  it("shows localized error without exposing raw server error when save fails", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "SQLSTATE 23505 raw server error" }, 500));
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "99.5" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Failed to update price");
    expect(alert.textContent).not.toContain("SQLSTATE 23505");
    expect(onSaved).not.toHaveBeenCalled();
    expect(mocks.toastSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "30.00" })).toBeTruthy();
  });

  it("shows validation error and reverts when negative price is submitted", async () => {
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "-10" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/valid price/i);
    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(mocks.toastSpy).not.toHaveBeenCalled();
  });

  it("shows inline unchanged status without saving or showing toast when price is unchanged", () => {
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(mocks.toastSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("Price unchanged");
  });

  it("ignores Enter during IME composition", () => {
    const onSaved = vi.fn();
    render(React.createElement(PriceCell, { productId: "p-1", initialPrice: 30, onSaved }));

    fireEvent.click(screen.getByRole("button", { name: "30.00" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "45" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
