// @vitest-environment jsdom
// #501 (docs/archive/design-notes/delivery-v2-phase-2.md §2, spec FR-20): saved addresses at checkout.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, act } from "@testing-library/react";
import { SavedAddressPicker } from "@/components/delivery/SavedAddressPicker";
import type { SavedAddress } from "@/lib/hooks/useAddressBook";

const h = React.createElement;
const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/user-fetch", () => ({ userFetch: (url: string, init?: RequestInit) => fetchMock(url, init) }));

import { useCheckoutAddressBook } from "@/components/storefront/checkout/useCheckoutAddressBook";
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft } from "@/components/storefront/checkout/checkout-draft";
import { EMPTY_ADDRESS_DETAILS } from "@/lib/address-details";
import { NO_DELIVERY_TIME } from "@/lib/delivery-time";

afterEach(() => { cleanup(); fetchMock.mockReset(); sessionStorage.clear(); });

const addr = (over: Partial<SavedAddress>): SavedAddress => ({
  id: "a1", label: null, city: "Bakı", address_line: "Nizami 3", is_default: false, last_used_at: "2026-12-19T10:00:00Z",
  building: null, entrance: null, floor: null, apartment: null, landmark: null, ...over,
});

describe("SavedAddressPicker", () => {
  it("shows nothing when the customer has no saved address", () => {
    const { container } = render(h(SavedAddressPicker, { addresses: [], value: "", onChange: () => {} }));
    expect(container.innerHTML).toBe("");
  });
  it("lists the addresses with their details and a new-address choice", () => {
    const onChange = vi.fn();
    render(h(SavedAddressPicker, {
      addresses: [addr({ id: "a1", label: "Ev", is_default: true, floor: "5" }), addr({ id: "a2", address_line: "Füzuli 10" })],
      value: "a1", onChange,
    }));
    expect(screen.getByText("Ev")).toBeTruthy();
    expect(screen.getByText("AddressBook.defaultBadge")).toBeTruthy();
    expect(screen.getByText("Delivery.detailFloor 5")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Füzuli 10/));
    expect(onChange).toHaveBeenCalledWith("a2");
    fireEvent.click(screen.getByLabelText("AddressBook.newAddress"));
    expect(onChange).toHaveBeenCalledWith("");
  });
});

describe("useCheckoutAddressBook", () => {
  const list = [addr({ id: "a1", address_line: "Füzuli 10" }), addr({ id: "a2", address_line: "Nizami 3", is_default: true })];
  let api: ReturnType<typeof useCheckoutAddressBook> | null = null;
  const Probe = ({ enabled = true, apply, canPrefill, initialSavedId }: { enabled?: boolean; apply: (a: SavedAddress) => void; canPrefill?: () => boolean; initialSavedId?: string }) => {
    api = useCheckoutAddressBook(enabled, apply, canPrefill, initialSavedId);
    return null;
  };

  it("picks the default address once the list loads and sends its id with the order", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => list });
    const apply = vi.fn();
    render(h(Probe, { apply }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith(list[1]));
    expect(api!.bodyFields()).toEqual({ customer_address_id: "a2" });
  });

  it("asks to save a typed address with its label once the customer types over the pick", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => list });
    render(h(Probe, { apply: () => {} }));
    await waitFor(() => expect(api!.savedId).toBe("a2"));
    act(() => { api!.detach(); api!.setLabel(" İş "); });
    expect(api!.bodyFields()).toEqual({ save_address: true, address_label: "İş" });
    act(() => api!.setSaveNew(false));
    expect(api!.bodyFields()).toEqual({});
  });

  it("leaves an address the customer already typed alone when the list arrives late", async () => {
    let resolve: (v: unknown) => void = () => {};
    fetchMock.mockReturnValue(new Promise((r) => { resolve = r; }));
    const apply = vi.fn();
    render(h(Probe, { apply, canPrefill: () => false }));
    await act(async () => { resolve({ ok: true, json: async () => list }); });
    await waitFor(() => expect(api!.addresses).toHaveLength(2));
    expect(apply).not.toHaveBeenCalled();
    expect(api!.savedId).toBe("");
    expect(api!.bodyFields()).toEqual({ save_address: true });
  });

  it("keeps a persisted savedId when it still exists in the loaded list even if canPrefill is false", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => list });
    const apply = vi.fn();
    render(h(Probe, { apply, canPrefill: () => false, initialSavedId: "a1" }));
    await waitFor(() => expect(api!.addresses).toHaveLength(2));
    expect(api!.savedId).toBe("a1");
    expect(apply).not.toHaveBeenCalled();
    expect(api!.bodyFields()).toEqual({ customer_address_id: "a1" });
  });

  it("clears a persisted savedId if it no longer exists in the loaded list", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => list });
    const apply = vi.fn();
    render(h(Probe, { apply, canPrefill: () => false, initialSavedId: "deleted-id" }));
    await waitFor(() => expect(api!.addresses).toHaveLength(2));
    await waitFor(() => expect(api!.savedId).toBe(""));
    expect(apply).not.toHaveBeenCalled();
    expect(api!.bodyFields()).toEqual({ save_address: true });
  });

  it("preserves initialSavedId across false -> true enabled transition until addresses load", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => list });
    const apply = vi.fn();
    const { rerender } = render(h(Probe, { enabled: false, apply, canPrefill: () => false, initialSavedId: "a1" }));
    expect(api!.savedId).toBe("a1");

    rerender(h(Probe, { enabled: true, apply, canPrefill: () => false, initialSavedId: "a1" }));
    await waitFor(() => expect(api!.addresses).toHaveLength(2));
    expect(api!.savedId).toBe("a1");
    expect(api!.bodyFields()).toEqual({ customer_address_id: "a1" });
  });

  it("does not send customer_address_id when enabled is false even if initialSavedId is set", () => {
    const apply = vi.fn();
    render(h(Probe, { enabled: false, apply, initialSavedId: "a1" }));
    expect(api!.bodyFields()).toEqual({});
  });
});

describe("checkout-draft savedAddressId (#705)", () => {
  it("persists and restores savedAddressId and stays backward-compatible with older drafts", () => {
    saveCheckoutDraft({
      form: { customer_name: "Aysel", customer_phone: "+994501234567", delivery_address: "Nizami 3", notes: "" },
      way: "delivery",
      city: "Bakı",
      methodId: "m1",
      time: NO_DELIVERY_TIME,
      details: EMPTY_ADDRESS_DETAILS,
      pin: null,
      savedAddressId: "addr-1",
    });
    expect(loadCheckoutDraft().savedAddressId).toBe("addr-1");

    sessionStorage.setItem("checkout_form_draft", JSON.stringify({ customer_name: "Legacy", delivery_address: "Old st" }));
    const legacy = loadCheckoutDraft();
    expect(legacy.form.customer_name).toBe("Legacy");
    expect(legacy.savedAddressId).toBe("");

    clearCheckoutDraft();
    expect(loadCheckoutDraft().savedAddressId).toBe("");
  });
});
