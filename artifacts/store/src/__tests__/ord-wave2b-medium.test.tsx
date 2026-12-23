// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetchSpy, adminJson: adminJsonOver(mocks.adminFetchSpy) };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? React.createElement("div", null, children) : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement("h2", null, children),
  DialogDescription: ({ children }: { children: React.ReactNode }) => React.createElement("p", null, children),
}));
import AdminCouponsPage from "@/pages/admin/CouponsPage";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { ReceiptBody } from "@/components/admin/counter/ReceiptBody";
import { jsonResponse as jsonRes } from "@/__tests__/helpers/http";

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe("Wave 2B Medium ORD fixes", () => {
  it("ORD-006: CouponsPage confirms delete via ConfirmDialog and surfaces 409 FK errors", async () => {
    const coupon = { id: "c1", code: "USED10", description: null, discount_type: "percentage", discount_value: 10, min_order_amount: null, max_uses: null, used_count: 1, is_active: true, expires_at: null };
    mocks.adminFetchSpy.mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === "DELETE" ? jsonRes({ error: "Cannot delete a coupon that has been used in orders. Deactivate it instead." }, 409) : jsonRes([coupon]),
    );
    render(<AdminCouponsPage />);
    await screen.findByText("USED10");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.delete" }));
    expect(mocks.adminFetchSpy.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);

    const confirmButtons = screen.getAllByRole("button", { name: "Admin.Common.delete" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Admin.Coupons.errInUse");
    expect(screen.getByText("USED10")).toBeTruthy();
  });

  it("ORD-007: AgedReservationsList sends days param", async () => {
    mocks.adminFetchSpy.mockResolvedValue(jsonRes([]));
    render(<AgedReservationsList canRelease />);
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledWith("/api/admin/reservations/aged?days=30"));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "60" } });
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledWith("/api/admin/reservations/aged?days=60"));
  });

  it("ORD-008: CreateDepositModal resets customer fields on reopen and updates price across variants", async () => {
    mocks.adminFetchSpy.mockResolvedValue(jsonRes({ items: [{ variant_id: "v1", sku: "S1", title: "Item 1", price: 42, available: 2 }] }));
    const { rerender } = render(<CreateDepositModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Admin.Reservations.customerName"), { target: { value: "Orkhan" } });
    fireEvent.change(screen.getByLabelText("Admin.Reservations.itemVariant"), { target: { value: "S1" } });
    fireEvent.click(await screen.findByText(/Item 1/));
    expect((screen.getByLabelText("Admin.Reservations.agreedPrice") as HTMLInputElement).value).toBe("42");

    rerender(<CreateDepositModal open={false} onClose={vi.fn()} onCreated={vi.fn()} />);
    rerender(<CreateDepositModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    expect((screen.getByLabelText("Admin.Reservations.customerName") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Admin.Reservations.agreedPrice") as HTMLInputElement).value).toBe("");
  });

  it("ORD-010: ReceiptBody prints gross line amounts so lines - discount === total", () => {
    render(
      <ReceiptBody
        id="inpage-receipt"
        sale={{
          sale_number: 7, sold_at: "2026-12-06T10:00:00Z", payment_method: "cash", status: "posted",
          bundle_discount: 15, owner_discount: 5, total_amount: 80,
          lines: [
            { line_no: 1, quantity: 2, charged_unit_price: 50, net_line_total: 80, product_variants: { sku: "SKU1", products: { product_translations: [{ lang_code: "en", title: "Kettle" }] } } },
          ],
        }}
        shop={{ name: "Test Shop", phone: "" }}
        locale="en"
        labels={{ defaultTitle: "Receipt", salePrefix: "Sale", voidedSuffix: " (VOID)", cashierLabel: "Cashier:", productFallback: "Item", discountLabel: "Discount:", totalLabel: "TOTAL:", paymentMethodLabel: "Pay:", paymentMethods: { cash: "Cash" }, thankYou: "Thanks", currencyCode: "AZN", showLineCurrency: true }}
      />,
    );
    expect(screen.getByText("100.00 AZN")).toBeTruthy();
    expect(screen.getByText("−20.00 AZN")).toBeTruthy();
    expect(screen.getByText("80.00 AZN")).toBeTruthy();
  });
});
