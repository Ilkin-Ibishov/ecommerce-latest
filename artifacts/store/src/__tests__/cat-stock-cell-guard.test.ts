// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { StockCell } from "@/components/admin/StockCell";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

// #441: a quick stock edit first reads the order hold queue; here no order holds anything.
vi.mock("@/lib/supabase/client", () => {
  const empty = Promise.resolve({ data: [], error: null });
  const builder = { select: () => builder, eq: () => empty, in: () => empty };
  return { createClient: () => ({ from: () => builder }) };
});
vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CAT-004 UI: StockCell multi-variant guard and IME-safe Enter", () => {
  it("renders a link to the variant manager instead of an inline editor when variantCount > 1", () => {
    const onSaved = vi.fn();
    render(
      React.createElement(StockCell, {
        productId: "p-multi",
        initialStock: 10,
        variantCount: 3,
        onSaved,
      }),
    );

    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/admin/products/p-multi/edit");
    expect(link.textContent).toContain("10");
    expect(link.textContent).toContain("(3)");
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
  });

  it("allows inline stock adjustment when variantCount === 1 and ignores Enter during IME composition", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ success: true, stock: 15 }, 200));
    const onSaved = vi.fn();

    render(
      React.createElement(StockCell, {
        productId: "p-single",
        initialStock: 7,
        variantCount: 1,
        onSaved,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "7" }));
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "15" } });

    // IME composing Enter must not submit
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();

    // Normal Enter submits
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith("p-single", 15);
    });
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/p-single/stock"),
      expect.objectContaining({ method: "PATCH" }),
    );
  });
});
