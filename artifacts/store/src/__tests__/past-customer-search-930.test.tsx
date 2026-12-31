// @vitest-environment jsdom
// #930: a seller taking a phone or WhatsApp order picks an earlier customer of the store instead of typing them again.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

type Answer = { data: unknown[] | null; error: { message: string } | null };
const mocks = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  answer: { data: [], error: null } as Answer,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    const builder: Record<string, (...args: unknown[]) => unknown> = {};
    for (const method of ["from", "select", "filter", "order"]) {
      builder[method] = (...args: unknown[]) => {
        mocks.calls.push({ method, args });
        return builder;
      };
    }
    builder.limit = (...args: unknown[]) => {
      mocks.calls.push({ method: "limit", args });
      return Promise.resolve(mocks.answer);
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver, jsonResponse } = await import("./helpers/http");
  const adminFetch = vi.fn(async () => jsonResponse({ items: [] }));
  return { adminFetch, adminJson: adminJsonOver(adminFetch) };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/orders/new", vi.fn()],
}));

import { onePerPhone, pastCustomerMatch, phoneKey, PAST_CUSTOMERS_SHOWN } from "@/lib/queries/past-customers";
import { PastCustomerSearch } from "@/components/admin/order-desk/PastCustomerSearch";
import NewOrderPage from "@/pages/admin/NewOrderPage";

const row = (name: string, phone: string, created_at: string) => ({ customer_name: name, customer_phone: phone, created_at });

describe("pastCustomerMatch", () => {
  const PHONE_50111 = "5[^0-9]*0[^0-9]*1[^0-9]*1[^0-9]*1";

  it("matches a phone typed in any spacing by its digits without 994 or the leading 0", () => {
    for (const typed of ["050 111", "+994 50 111", "50111", "(050) 111"]) {
      expect(pastCustomerMatch(typed)).toEqual({ column: "customer_phone", op: "imatch", pattern: PHONE_50111 });
    }
  });

  it("finds a phone the seller saved with spaces, dashes or brackets, and only one holding those digits in order", () => {
    const re = new RegExp(pastCustomerMatch("050 111")!.pattern, "i");
    expect(re.test("+994 50 111 22 33")).toBe(true);
    expect(re.test("+994501112233")).toBe(true);
    expect(re.test("050-111-22-33")).toBe(true);
    expect(re.test("+994 55 222 33 44")).toBe(false);
  });

  it("waits for three digits of a phone", () => {
    expect(pastCustomerMatch("05")).toBeNull();
    expect(pastCustomerMatch("+994")).toBeNull();
    expect(pastCustomerMatch("+994 5")).toBeNull();
  });

  it("matches a name as a part, with LIKE wildcards typed literally", () => {
    expect(pastCustomerMatch(" Aysel ")).toEqual({ column: "customer_name", op: "ilike", pattern: "%Aysel%" });
    expect(pastCustomerMatch("50%_x")).toEqual({ column: "customer_name", op: "ilike", pattern: "%50\\%\\_x%" });
    expect(pastCustomerMatch("   ")).toBeNull();
    expect(pastCustomerMatch("A")).toBeNull();
  });
});

describe("phoneKey", () => {
  it("is the same for one Azerbaijani number in any spacing, and keeps an international one", () => {
    expect(phoneKey("+994 50 111 22 33")).toBe("+994501112233");
    expect(phoneKey("050 111 22 33")).toBe("+994501112233");
    expect(phoneKey("+1 (415) 555-0100")).toBe("+14155550100");
  });
});

describe("onePerPhone", () => {
  it("keeps one row per phone with the name of its newest order, newest first", () => {
    const out = onePerPhone([
      row("Aysel Məmmədova", "+994501112233", "2026-12-30T10:00:00Z"),
      row("Nigar", "+994552223344", "2026-12-29T10:00:00Z"),
      row("Aysel", "+994501112233", "2026-12-01T10:00:00Z"),
    ]);
    expect(out).toEqual([
      { name: "Aysel Məmmədova", phone: "+994501112233", lastOrderAt: "2026-12-30T10:00:00Z" },
      { name: "Nigar", phone: "+994552223344", lastOrderAt: "2026-12-29T10:00:00Z" },
    ]);
  });

  it("treats one phone saved spaced and compact as one customer", () => {
    const out = onePerPhone([
      row("Aysel", "+994 50 111 22 33", "2026-12-30T10:00:00Z"),
      row("Aysel M.", "+994501112233", "2026-12-01T10:00:00Z"),
    ]);
    expect(out).toEqual([{ name: "Aysel", phone: "+994 50 111 22 33", lastOrderAt: "2026-12-30T10:00:00Z" }]);
  });

  it("shows at most six customers", () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`M${i}`, `+99450000000${i}`, "2026-12-30T10:00:00Z"));
    expect(onePerPhone(rows)).toHaveLength(PAST_CUSTOMERS_SHOWN);
  });
});

describe("PastCustomerSearch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.calls.length = 0;
    mocks.answer = { data: [], error: null };
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const typeAndWait = async (text: string) => {
    fireEvent.change(screen.getByLabelText("Admin.OrderDesk.pastCustomerLabel"), { target: { value: text } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    await act(async () => {});
  };

  it("reads the store's orders by phone digits and hands the picked customer to the form", async () => {
    mocks.answer = { data: [row("Aysel", "+994501112233", "2026-12-30T10:00:00Z")], error: null };
    const onPick = vi.fn();
    render(<PastCustomerSearch onPick={onPick} />);
    await typeAndWait("050 111");

    expect(mocks.calls).toContainEqual({ method: "from", args: ["orders"] });
    expect(mocks.calls).toContainEqual({ method: "filter", args: ["customer_phone", "imatch", "5[^0-9]*0[^0-9]*1[^0-9]*1[^0-9]*1"] });
    expect(screen.getByText("Aysel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.pastCustomerPickAria" }));
    expect(onPick).toHaveBeenCalledWith({ name: "Aysel", phone: "+994501112233", lastOrderAt: "2026-12-30T10:00:00Z" });
    expect((screen.getByLabelText("Admin.OrderDesk.pastCustomerLabel") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Aysel")).toBeNull();
  });

  it("does not search, or say nobody matches, while a phone has under three digits", async () => {
    render(<PastCustomerSearch onPick={vi.fn()} />);
    await typeAndWait("+994");
    expect(mocks.calls).toHaveLength(0);
    expect(screen.queryByText("Admin.OrderDesk.pastCustomerNone")).toBeNull();
  });

  it("keeps Enter in the box, so it never sends the order form", () => {
    render(<PastCustomerSearch onPick={vi.fn()} />);
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    screen.getByLabelText("Admin.OrderDesk.pastCustomerLabel").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("says when nobody matches", async () => {
    render(<PastCustomerSearch onPick={vi.fn()} />);
    await typeAndWait("Zərifə");
    expect(screen.getByText("Admin.OrderDesk.pastCustomerNone")).toBeTruthy();
  });

  it("says the search failed instead of nobody found, so the seller types the customer", async () => {
    mocks.answer = { data: null, error: { message: "boom" } };
    render(<PastCustomerSearch onPick={vi.fn()} />);
    await typeAndWait("Aysel");
    expect(screen.getByText("Admin.OrderDesk.pastCustomerFailed")).toBeTruthy();
    expect(screen.queryByText("Admin.OrderDesk.pastCustomerNone")).toBeNull();
  });
});

describe("new phone or WhatsApp order page", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.calls.length = 0;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("fills the name and phone from the picked customer and keeps both editable", async () => {
    mocks.answer = { data: [row("Aysel", "+994501112233", "2026-12-30T10:00:00Z")], error: null };
    render(<NewOrderPage />);
    fireEvent.change(screen.getByLabelText("Admin.OrderDesk.pastCustomerLabel"), { target: { value: "Ays" } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.pastCustomerPickAria" }));

    const name = screen.getByLabelText(/Admin.OrderDesk.customerName/) as HTMLInputElement;
    const phone = screen.getByLabelText(/Admin.OrderDesk.customerPhone/) as HTMLInputElement;
    expect(name.value).toBe("Aysel");
    expect(phone.value).toBe("+994501112233");
    fireEvent.change(name, { target: { value: "Aysel Məmmədova" } });
    expect(name.value).toBe("Aysel Məmmədova");
  });
});
