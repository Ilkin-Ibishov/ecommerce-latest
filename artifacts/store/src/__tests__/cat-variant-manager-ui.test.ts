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
    role: "staff" as "admin" | "staff" | "customer" | null,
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
});
