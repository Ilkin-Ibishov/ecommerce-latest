// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { jsonResponse } from "@/__tests__/helpers/http";

vi.mock("@/lib/i18n/context", async () => {
  // The admin UI runs in English by default: render the real English dictionary.
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetchSpy, adminJson: adminJsonOver(mocks.adminFetchSpy) };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    children: React.ReactNode;
  }) =>
    open
      ? React.createElement(
          "div",
          { "data-testid": "dialog" },
          React.createElement("button", {
            type: "button",
            "data-testid": "mock-dialog-dismiss",
            onClick: () => onOpenChange?.(false),
          }),
          children,
        )
      : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement("h2", null, children),
}));

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe("ORD-001: CreateDepositModal", () => {
  it("CreateDepositModal creates a deposit via /admin/counter/lookup", async () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/admin/counter/lookup") && init?.body === '{"q":"SKU-1"}') {
        return jsonResponse({
          matched_by: "search",
          items: [{ variant_id: "var-1", sku: "SKU-1", title: "Blue Headphones", price: 85, available: 3 }],
        });
      }
      if (url.includes("/admin/reservations")) {
        return jsonResponse({ id: "res-new", reservation_number: "RES-1234" }, 201);
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    render(React.createElement(CreateDepositModal, { open: true, onClose, onCreated }));
    fireEvent.change(screen.getByLabelText("Item / Variant"), { target: { value: "SKU-1" } });
    fireEvent.click(await screen.findByText(/Blue Headphones/));

    fireEvent.change(screen.getByLabelText("Customer Name"), { target: { value: "Aysel" } });
    fireEvent.change(screen.getByLabelText("Customer Phone"), { target: { value: "+994501112233" } });
    fireEvent.change(screen.getByLabelText("Deposit Paid (AZN)"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Deposit/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    const calledUrls = mocks.adminFetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes("/admin/stocktakes/variants"))).toBe(false);

    const postCall = mocks.adminFetchSpy.mock.calls.find((c) => String(c[0]).includes("/admin/reservations"));
    expect(JSON.parse(String(postCall![1].body))).toEqual({
      variant_id: "var-1",
      quantity: 1,
      customer_name: "Aysel",
      customer_phone: "+994501112233",
      hold_type: "deposit",
      agreed_price: 85,
      paid_amount: 25,
      // S7: how the deposit was paid; cash unless the seller picks card.
      payment_method: "cash",
    });
  });

  it("says that the variant lookup failed, in the shop's language and not in the API's", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "Lookup unavailable" }, 500));
    render(React.createElement(CreateDepositModal, { open: true, onClose: vi.fn(), onCreated: vi.fn() }));
    fireEvent.change(screen.getByLabelText("Item / Variant"), { target: { value: "ABC" } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Failed to load variants");
  });

  it("updates agreed price when changing variant and ignores Enter during IME composition", async () => {
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.body === '{"q":"ITEM"}') {
        return jsonResponse({
          items: [
            { variant_id: "v-1", sku: "SKU-A", title: "Item A", price: 40, available: 2 },
            { variant_id: "v-2", sku: "SKU-B", title: "Item B", price: 75, available: 1 },
          ],
        });
      }
      return jsonResponse({ items: [{ variant_id: "v-2", sku: "SKU-B", title: "Item B", price: 75, available: 1 }] });
    });

    render(React.createElement(CreateDepositModal, { open: true, onClose: vi.fn(), onCreated: vi.fn() }));
    const search = screen.getByLabelText("Item / Variant");
    fireEvent.change(search, { target: { value: "ITEM" } });
    fireEvent.click(await screen.findByText(/Item A/));
    expect((screen.getByLabelText("Agreed Price (AZN)") as HTMLInputElement).value).toBe("40");

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const search2 = screen.getByLabelText("Item / Variant");
    fireEvent.change(search2, { target: { value: "SKU-B" } });
    await screen.findByText(/Item B/);
    // Enter while composing must not auto-pick
    fireEvent.keyDown(search2, { key: "Enter", isComposing: true });
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    // Non-composing Enter selects single match
    fireEvent.keyDown(search2, { key: "Enter", isComposing: false });
    expect((screen.getByLabelText("Agreed Price (AZN)") as HTMLInputElement).value).toBe("75");
  });

  it("blocks dialog dismissal while deposit submission is in flight", async () => {
    let resolvePost!: (r: Response) => void;
    const pendingPost = new Promise<Response>((resolve) => { resolvePost = resolve; });
    const onClose = vi.fn();

    mocks.adminFetchSpy.mockImplementation((url: string) => {
      if (url.includes("/admin/reservations")) return pendingPost;
      return Promise.resolve(jsonResponse({
        items: [{ variant_id: "var-1", sku: "SKU-1", title: "Item A", price: 50, available: 2 }],
      }));
    });

    render(React.createElement(CreateDepositModal, { open: true, onClose, onCreated: vi.fn() }));
    fireEvent.change(screen.getByLabelText("Item / Variant"), { target: { value: "SKU-1" } });
    fireEvent.click(await screen.findByText(/Item A/));
    fireEvent.change(screen.getByLabelText("Customer Name"), { target: { value: "Aysel" } });
    fireEvent.change(screen.getByLabelText("Customer Phone"), { target: { value: "+994501112233" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Deposit/i }));

    await waitFor(() => expect((screen.getByRole("button", { name: /Creating/i }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByTestId("mock-dialog-dismiss"));
    expect(onClose).not.toHaveBeenCalled();

    resolvePost(jsonResponse({ id: "res-1" }, 201));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
