// @vitest-environment jsdom
// #617: staff forms (phone order, acceptance, change) offer the store's windows of the chosen day as quick picks.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { useState } from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));
const DAYS = { days: [
  { date: "2026-12-24", slots: [
    { id: "s-1", start: "10:00", end: "14:00", full: false },
    { id: "s-2", start: "18:00", end: "21:00", full: true },
  ] },
  { date: "2026-12-25", slots: null },
] };
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
  ok: true, status: 200, json: async () => DAYS, text: async () => JSON.stringify(DAYS),
}));

import { DeliveryWindowFields } from "@/components/delivery/DeliveryWindowFields";
import type { DeliveryWindowInput } from "@/lib/delivery-time";

let last: DeliveryWindowInput | null = null;
function Harness({ methodId, date }: { methodId?: string; date: string }) {
  const [value, setValue] = useState<DeliveryWindowInput>({ date, start: "", end: "" });
  return React.createElement(DeliveryWindowFields, { value, methodId, onChange: (v: DeliveryWindowInput) => { last = v; setValue(v); } });
}

beforeEach(() => { last = null; fetchMock.mockClear(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("staff window quick picks (#617)", () => {
  it("fills the hours from a free window and offers no full one", async () => {
    render(React.createElement(Harness, { methodId: "m-1", date: "2026-12-24" }));
    const free = await screen.findByText("10:00–14:00");
    expect((screen.getByText("18:00–21:00").closest("button") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(free.closest("button")!);
    expect(last).toEqual({ date: "2026-12-24", start: "10:00", end: "14:00" });
  });

  it("shows nothing for a day without windows, or without a method", async () => {
    render(React.createElement(Harness, { methodId: "m-1", date: "2026-12-25" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("store-slot-picks")).toBeNull();
    cleanup();
    fetchMock.mockClear();
    render(React.createElement(Harness, { date: "2026-12-24" }));
    expect(screen.queryByTestId("store-slot-picks")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
