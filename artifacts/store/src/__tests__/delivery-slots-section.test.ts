// @vitest-environment jsdom
// #617: the owner's time windows in Delivery settings: the switch, the lead time and the two lists.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, within } from "@testing-library/react";

const calls = vi.hoisted(() => ({ list: [] as { url: string; init?: RequestInit }[] }));
const state = vi.hoisted(() => ({
  settings: {} as Record<string, string>,
  slots: [] as { id: string; is_pickup: boolean; start: string; end: string; capacity: number | null }[],
  answer: { status: 200, body: null as unknown },
}));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/admin-fetch", () => ({
  adminJson: vi.fn(async (url: string, init?: RequestInit) => {
    calls.list.push({ url, init });
    if (url.endsWith("/admin/settings")) return init?.method === "PATCH" ? { success: true } : state.settings;
    return { closed_days: [], slots: state.slots };
  }),
  adminFetch: vi.fn(async (url: string, init?: RequestInit) => {
    calls.list.push({ url, init });
    const body = state.answer.body ?? { closed_days: [], slots: state.slots };
    return { ok: state.answer.status < 400, status: state.answer.status, json: async () => body };
  }),
}));

import { DeliverySlotsSection } from "@/pages/admin/settings/DeliverySlotsSection";

const sent = (method: string) => calls.list.filter((c) => c.init?.method === method);

beforeEach(() => {
  calls.list = [];
  state.settings = {};
  state.slots = [{ id: "s-1", is_pickup: false, start: "10:00", end: "14:00", capacity: 5 }];
  state.answer = { status: 200, body: null };
});
afterEach(() => cleanup());

describe("delivery time windows (#617)", () => {
  it("is off and lists 2 hours ahead by default, with each kind's windows", async () => {
    render(React.createElement(DeliverySlotsSection));
    expect(await screen.findByText("10:00–14:00")).toBeTruthy();
    expect((screen.getByRole("switch") as HTMLButtonElement).getAttribute("aria-checked")).toBe("false");
    expect((screen.getByLabelText(/Admin.DeliverySlots.lead\b/) as HTMLSelectElement).value).toBe("120");
    expect(within(screen.getByTestId("delivery-slots-pickup")).getByText("Admin.DeliverySlots.none")).toBeTruthy();
  });

  it("adds a pickup window without a limit, and refuses an end before the start", async () => {
    render(React.createElement(DeliverySlotsSection));
    await screen.findByText("10:00–14:00");
    const pickup = within(screen.getByTestId("delivery-slots-pickup"));
    fireEvent.click(pickup.getByText("Admin.DeliverySlots.add"));
    fireEvent.change(pickup.getByLabelText("Admin.DeliverySlots.start"), { target: { value: "18:00" } });
    fireEvent.change(pickup.getByLabelText("Admin.DeliverySlots.end"), { target: { value: "12:00" } });
    fireEvent.click(pickup.getByText("Admin.DeliverySlots.save"));
    expect(await screen.findByText("Admin.DeliverySlots.hoursInvalid")).toBeTruthy();
    expect(sent("POST")).toHaveLength(0);
    fireEvent.change(pickup.getByLabelText("Admin.DeliverySlots.end"), { target: { value: "21:00" } });
    state.answer.body = { closed_days: [], slots: [...state.slots, { id: "s-2", is_pickup: true, start: "18:00", end: "21:00", capacity: null }] };
    fireEvent.click(pickup.getByText("Admin.DeliverySlots.save"));
    await waitFor(() => expect(pickup.getByText("18:00–21:00")).toBeTruthy());
    expect(sent("POST")[0]!.url).toBe("/api/admin/delivery-schedule/slots");
    expect(JSON.parse(String(sent("POST")[0]!.init!.body))).toEqual({ start: "18:00", end: "21:00", capacity: null, is_pickup: true });
  });

  it("saves the switch and the lead time as store settings", async () => {
    render(React.createElement(DeliverySlotsSection));
    await screen.findByText("10:00–14:00");
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.change(screen.getByLabelText(/Admin.DeliverySlots.lead\b/), { target: { value: "60" } });
    await waitFor(() => expect(sent("PATCH")).toHaveLength(2));
    expect(sent("PATCH").map((c) => JSON.parse(String(c.init!.body)))).toEqual([
      { delivery_slots_enabled: "true" }, { delivery_slot_lead_minutes: "60" },
    ]);
  });
});
