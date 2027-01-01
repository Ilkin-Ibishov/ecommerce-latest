// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import { jsonResponse } from "@/__tests__/helpers/http";

vi.mock("@/lib/i18n/context", async () => {
  // The admin UI runs in English by default: render the real English dictionary.
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  roleState: {
    role: "staff" as "admin" | "staff" | null,
    isAdmin: false,
    isStaff: true,
    loading: false,
  },
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.roleState.role, { loading: mocks.roleState.loading }) }; });

vi.mock("@/components/admin/VariantMovementHistoryModal", () => ({
  VariantMovementHistoryModal: () => null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminFetchSpy.mockResolvedValue(
    jsonResponse({
      variants: [
        {
          id: "var-1",
          sku: "SKU-1",
          barcode: null,
          price: 19.99,
          on_hand: 5,
          unit_of_measure: "pcs",
          is_default: true,
          sort_order: 0,
        },
      ],
    }),
  );
});

afterEach(() => {
  cleanup();
});

describe("CAT-008 UI: ProductVariantManager hides variant creation from staff and resolves role safely", () => {
  it("hides Add Variant and shows staff notice when userRole is omitted and session role is staff", async () => {
    mocks.roleState = { role: "staff", isAdmin: false, isStaff: true, loading: false };

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));

    await waitFor(() => {
      expect(screen.getByText("SKU-1")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /Add Variant/i })).toBeNull();
    expect(screen.getByText(/Prices are read-only/i)).toBeTruthy();
  });

  it("fails closed (hides Add Variant) while session role is still loading", async () => {
    mocks.roleState = { role: null, isAdmin: false, isStaff: false, loading: true };

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));

    await waitFor(() => {
      expect(screen.getByText("SKU-1")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /Add Variant/i })).toBeNull();
  });

  it("shows Add Variant form for admin when session role resolves to admin", async () => {
    mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));

    const addBtn = await screen.findByRole("button", { name: /Add Variant/i });
    fireEvent.click(addBtn);

    expect(screen.getByLabelText("Price (AZN)")).toBeTruthy();
    expect(screen.getByLabelText("Initial Stock (Opening Balance)")).toBeTruthy();
    expect(screen.getByLabelText("Cost Price (Admin Only)")).toBeTruthy();
  });

  it("renders option badges, exposes option selectors & UOM on edit, and sends option_value_ids on create (#754)", async () => {
    mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };
    mocks.adminFetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          option_types: [
            {
              id: "ot-size",
              name: "Size",
              sort_order: 0,
              values: [
                { id: "ov-30", value: "30 cm", sort_order: 0 },
                { id: "ov-50", value: "50 cm", sort_order: 1 },
              ],
            },
          ],
          variants: [
            {
              id: "var-1",
              sku: "TEDDY-30",
              barcode: null,
              price: 25,
              on_hand: 4,
              unit_of_measure: "pcs",
              is_default: true,
              sort_order: 0,
              options: [{ option_type_id: "ot-size", option_type_name: "Size", option_value_id: "ov-30", value: "30 cm" }],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ id: "var-2" }, 201))
      .mockResolvedValueOnce(jsonResponse({ variants: [], option_types: [] }));

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));

    expect(await screen.findByText("Size: 30 cm")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    expect(screen.getByLabelText("Unit of Measure")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));

    fireEvent.click(screen.getByRole("button", { name: /Add Variant/i }));
    fireEvent.change(screen.getByLabelText("Size"), { target: { value: "ov-50" } });
    fireEvent.change(screen.getByLabelText("Price (AZN)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Cost Price (Admin Only)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Variant/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Price must be greater than 0");

    fireEvent.change(screen.getByLabelText("Price (AZN)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Variant/i }));

    await waitFor(() => {
      const postCall = mocks.adminFetchSpy.mock.calls.find((c) => c[1]?.method === "POST");
      expect(postCall).toBeTruthy();
      expect(JSON.parse(postCall![1].body as string)).toMatchObject({
        price: 40,
        cost_price: 10,
        option_value_ids: ["ov-50"],
      });
    });
  });

  it("omits unchanged null cost_price on edit (copied product #315) and preserves UOM when cleared (H-2, M-7)", async () => {
    mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };
    mocks.adminFetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          option_types: [],
          variants: [{
            id: "var-copy", sku: "COPY-1", barcode: null, price: 30, on_hand: 1,
            unit_of_measure: "kg", cost_price: null, cost_is_free: false, is_default: true, sort_order: 0,
          }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ variants: [], option_types: [] }));

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));
    await screen.findByText("COPY-1");
    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    fireEvent.change(screen.getByLabelText("Unit of Measure"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: /Save Variant/i }));

    await waitFor(() => {
      const patchCall = mocks.adminFetchSpy.mock.calls.find((c) => c[1]?.method === "PATCH");
      expect(patchCall).toBeTruthy();
      const sent = JSON.parse(patchCall![1].body as string);
      expect(sent).not.toHaveProperty("cost_price");
      expect(sent.unit_of_measure).toBe("kg");
    });
  });

  it("shows visible error when fetching variants fails (M-9)", async () => {
    mocks.roleState = { role: "admin", isAdmin: true, isStaff: false, loading: false };
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "boom" }, 500));

    render(React.createElement(ProductVariantManager, { productId: "prod-1" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Failed to load variants");
  });
});
