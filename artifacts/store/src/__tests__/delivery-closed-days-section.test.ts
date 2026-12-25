// @vitest-environment jsdom
// #714: the owner closes single days for new orders in Delivery settings.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

const calls = vi.hoisted(() => ({ list: [] as { url: string; init?: RequestInit }[] }));
const state = vi.hoisted(() => ({
  days: [] as { day: string; note: string | null }[],
  answer: { status: 200, body: null as unknown },
}));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@workspace/common", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/common")>()),
  bakuTodayIso: () => "2026-12-25",
}));
vi.mock("@/lib/admin-fetch", () => ({
  adminJson: vi.fn(async (url: string, init?: RequestInit) => {
    calls.list.push({ url, init });
    return { closed_days: state.days, slots: [] };
  }),
  adminFetch: vi.fn(async (url: string, init?: RequestInit) => {
    calls.list.push({ url, init });
    const body = state.answer.body ?? { closed_days: state.days, slots: [] };
    return { ok: state.answer.status < 400, status: state.answer.status, json: async () => body };
  }),
}));

import { DeliveryClosedDaysSection } from "@/pages/admin/settings/DeliveryClosedDaysSection";

const sent = (method: string) => calls.list.filter((c) => c.init?.method === method);
const dayInput = () => screen.getByLabelText("Admin.DeliveryClosedDays.day") as HTMLInputElement;

// The mocked t() is a new function on every render, so the section loads the schedule again after renders: each test
// keeps state.days, the "server" list, in step with the answer it gives, as the real API would be.
beforeEach(() => {
  calls.list = [];
  state.days = [];
  state.answer = { status: 200, body: null };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("closed days (#714)", () => {
  it("says every day is open when none is closed, and limits the picker to today and later", async () => {
    render(React.createElement(DeliveryClosedDaysSection));
    expect(await screen.findByText("Admin.DeliveryClosedDays.none")).toBeTruthy();
    expect(dayInput().min).toBe("2026-12-25");
    expect(dayInput().max).toBe("2027-03-25");
  });

  it("closes a day with a note and lists it", async () => {
    render(React.createElement(DeliveryClosedDaysSection));
    await screen.findByText("Admin.DeliveryClosedDays.none");
    fireEvent.change(dayInput(), { target: { value: "2026-12-31" } });
    fireEvent.change(screen.getByLabelText(/Admin.DeliveryClosedDays.note\b/), { target: { value: "  Yeni il " } });
    state.days = [{ day: "2026-12-31", note: "Yeni il" }];
    state.answer.body = { closed_days: state.days, slots: [], affected_orders: 0 };
    fireEvent.click(screen.getByText("Admin.DeliveryClosedDays.close"));
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0].url).toBe("/api/admin/delivery-schedule/closed-days");
    expect(JSON.parse(String(sent("POST")[0].init?.body))).toEqual({ day: "2026-12-31", note: "Yeni il" });
    expect(await screen.findByText("Yeni il")).toBeTruthy();
    expect(screen.queryByText("Admin.DeliveryClosedDays.affected")).toBeNull();
    expect(dayInput().value).toBe("");
  });

  it("warns how many open orders fall on the closed day", async () => {
    render(React.createElement(DeliveryClosedDaysSection));
    await screen.findByText("Admin.DeliveryClosedDays.none");
    fireEvent.change(dayInput(), { target: { value: "2026-12-31" } });
    state.days = [{ day: "2026-12-31", note: null }];
    state.answer.body = { closed_days: state.days, slots: [], affected_orders: 3 };
    fireEvent.click(screen.getByText("Admin.DeliveryClosedDays.close"));
    expect(await screen.findByText("Admin.DeliveryClosedDays.affected")).toBeTruthy();
  });

  it("refuses a past day without asking the server", async () => {
    render(React.createElement(DeliveryClosedDaysSection));
    await screen.findByText("Admin.DeliveryClosedDays.none");
    fireEvent.change(dayInput(), { target: { value: "2026-12-20" } });
    // The browser's own min check stops a click first; a typed or pasted date can still reach the section's check.
    fireEvent.submit(dayInput().closest("form")!);
    expect(await screen.findByText("Admin.DeliveryClosedDays.dayInvalid")).toBeTruthy();
    expect(sent("POST")).toHaveLength(0);
  });

  it("opens a closed day again after a confirm, and keeps it when the owner says no", async () => {
    state.days = [{ day: "2027-01-01", note: null }];
    render(React.createElement(DeliveryClosedDaysSection));
    const reopen = await screen.findByText("Admin.DeliveryClosedDays.reopen");
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(reopen);
    expect(sent("DELETE")).toHaveLength(0);
    state.days = [];
    state.answer.body = { closed_days: [], slots: [] };
    fireEvent.click(reopen);
    await waitFor(() => expect(sent("DELETE")).toHaveLength(1));
    expect(sent("DELETE")[0].url).toBe("/api/admin/delivery-schedule/closed-days/2027-01-01");
    expect(await screen.findByText("Admin.DeliveryClosedDays.none")).toBeTruthy();
  });

  it("shows a refusal instead of listing the day", async () => {
    render(React.createElement(DeliveryClosedDaysSection));
    await screen.findByText("Admin.DeliveryClosedDays.none");
    fireEvent.change(dayInput(), { target: { value: "2026-12-31" } });
    state.answer = { status: 400, body: { error: "invalid_closed_day" } };
    fireEvent.click(screen.getByText("Admin.DeliveryClosedDays.close"));
    // The mock t() echoes every key, so the section cannot tell a known code here and shows the general text.
    expect(await screen.findByText("Admin.DeliveryClosedDays.saveFailed")).toBeTruthy();
  });
});
