// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { ProductOptionsPanel } from "@/components/admin/product-variants/ProductOptionsPanel";
import { jsonResponse } from "@/__tests__/helpers/http";

vi.mock("@/lib/i18n/context", async () => {
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ProductOptionsPanel (#754 audit M-8)", () => {
  it("prevents duplicate POST on rapid double-Enter and respects delete confirmation", async () => {
    let resolvePost!: (res: Response) => void;
    mocks.adminFetch.mockImplementationOnce(() => new Promise<Response>((r) => { resolvePost = r; }));
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const onChanged = vi.fn(async () => {});

    render(React.createElement(ProductOptionsPanel, {
      productId: "prod-1",
      optionTypes: [{ id: "ot-1", name: "Size", sort_order: 0, values: [{ id: "ov-1", value: "30 cm", sort_order: 0 }] }],
      onChanged,
    }));

    const valInput = screen.getByLabelText("Size: New value…");
    fireEvent.change(valInput, { target: { value: "50 cm" } });
    fireEvent.keyDown(valInput, { key: "Enter" });
    fireEvent.keyDown(valInput, { key: "Enter" });
    expect(mocks.adminFetch).toHaveBeenCalledTimes(1);

    resolvePost(jsonResponse({ id: "ov-2", value: "50 cm", sort_order: 1 }, 201));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Remove value 30 cm" }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(mocks.adminFetch).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });
});
