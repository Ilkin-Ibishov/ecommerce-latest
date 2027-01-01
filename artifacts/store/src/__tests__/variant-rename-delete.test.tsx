// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, renderHook, act, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { ProductOptionsPanel } from "@/components/admin/product-variants/ProductOptionsPanel";
import { useVariantLifecycle } from "@/components/admin/product-variants/useVariantLifecycle";
import type { VariantItem } from "@/components/admin/product-variants/types";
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

describe("rename an option (#785)", () => {
  it("PATCHes the new label and shows a translated refusal, never the server text", async () => {
    mocks.adminFetch.mockResolvedValueOnce(jsonResponse({ code: "option_value_exists", error: "raw server text" }, 409));
    const onChanged = vi.fn(async () => {});
    render(React.createElement(ProductOptionsPanel, {
      productId: "prod-1",
      optionTypes: [{ id: "ot-1", name: "Size", sort_order: 0, values: [{ id: "ov-1", value: "30 cm", sort_order: 0 }] }],
      onChanged,
    }));

    fireEvent.click(screen.getByRole("button", { name: "Rename value 30 cm" }));
    const input = screen.getByRole("textbox", { name: "Rename value 30 cm" });
    fireEvent.change(input, { target: { value: "50 cm" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "This option already exists.");
    expect(mocks.adminFetch.mock.calls[0]![0]).toContain("/admin/option-values/ov-1");
    expect(mocks.adminFetch.mock.calls[0]![1]).toEqual({ method: "PATCH", body: JSON.stringify({ value: "50 cm" }) });
    expect(onChanged).not.toHaveBeenCalled();

    mocks.adminFetch.mockResolvedValueOnce(jsonResponse({ success: true }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("textbox", { name: "Rename value 30 cm" })).toBeNull();
  });
});

describe("delete a variant (#785)", () => {
  it("sends DELETE and translates variant_has_history", async () => {
    mocks.adminFetch.mockResolvedValueOnce(jsonResponse({ code: "variant_has_history", error: "variant_has_history" }, 409));
    const fetchVariants = vi.fn(async () => {});
    const { result } = renderHook(() => useVariantLifecycle({ editingId: null, setEditingId: vi.fn(), fetchVariants }));

    await act(() => result.current.runLifecycleAction({ id: "v-2" } as VariantItem, "delete"));

    expect(mocks.adminFetch.mock.calls[0]![0]).toMatch(/\/admin\/variants\/v-2$/);
    expect(mocks.adminFetch.mock.calls[0]![1]).toEqual({ method: "DELETE" });
    expect(result.current.lifecycleError).toContain("Archive it instead");
    expect(fetchVariants).not.toHaveBeenCalled();
  });
});
