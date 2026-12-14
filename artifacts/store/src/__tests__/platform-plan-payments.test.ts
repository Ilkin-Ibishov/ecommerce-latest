// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * Platform Plan payments page (design note platform-plan-payments): the platform owner sees the plan
 * invoices that wait, "I paid" first, and confirms or rejects them through the S15 routes.
 */
const mocks = vi.hoisted(() => ({ platformFetch: vi.fn() }));
vi.mock("@/lib/platform/fetch", () => ({ platformFetch: mocks.platformFetch }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { actionErrorOf, canReject, orderPending, type PendingPlanInvoice } from "@/lib/platform/plan-payments";
import PlanPaymentsPage from "@/pages/platform/PlanPaymentsPage";

function inv(p: Partial<PendingPlanInvoice>): PendingPlanInvoice {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    store_id: "s1",
    plan: "business",
    billing_interval: "monthly",
    amount: 49,
    currency: "AZN",
    status: "open",
    claimed_at: null,
    created_at: "2027-01-01T10:00:00Z",
    stores: { slug: "gul" },
    store_name: "Gül Hədiyyə",
    ...p,
  };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("orderPending", () => {
  it("puts claimed first, longest waiting on top, then open newest first", () => {
    const c1 = inv({ id: "c1", status: "claimed", claimed_at: "2027-01-03T00:00:00Z" });
    const c2 = inv({ id: "c2", status: "claimed", claimed_at: "2027-01-02T00:00:00Z" });
    const o1 = inv({ id: "o1", created_at: "2027-01-01T00:00:00Z" });
    const o2 = inv({ id: "o2", created_at: "2027-01-05T00:00:00Z" });
    expect(orderPending([c1, c2], [o1, o2]).map((r) => r.id)).toEqual(["c2", "c1", "o2", "o1"]);
  });

  it("offers reject only after I paid", () => {
    expect(canReject(inv({ status: "claimed" }))).toBe(true);
    expect(canReject(inv({ status: "open" }))).toBe(false);
  });

  it("maps statuses to the page's error texts", () => {
    expect(actionErrorOf(409)).toBe("already_decided");
    expect(actionErrorOf(404)).toBe("not_found");
    expect(actionErrorOf(403)).toBe("forbidden");
    expect(actionErrorOf(500)).toBe("failed");
  });
});

describe("PlanPaymentsPage", () => {
  const claimed = inv({ id: "11111111-1111-4111-8111-111111111111", status: "claimed", claimed_at: "2027-01-02T09:00:00Z" });
  const open = inv({ id: "22222222-2222-4222-8222-222222222222", store_name: null, stores: { slug: "kitab" } });
  let calls: Array<{ path: string; method: string }>;

  beforeEach(() => {
    calls = [];
    mocks.platformFetch.mockReset();
    mocks.platformFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method ?? "GET" });
      if (path.endsWith("status=claimed")) return json({ data: [claimed] });
      if (path.endsWith("status=open")) return json({ data: [open] });
      if (path.endsWith("/confirm"))
        return json({ data: { id: claimed.id, plan: "business", period_start: "2027-01-02T09:00:00Z", period_end: "2027-02-02T09:00:00Z" } });
      if (path.endsWith("/reject")) return json({ error: "invoice_not_pending" }, 409);
      return json({}, 404);
    });
  });
  afterEach(() => cleanup());

  it("lists claimed then open, with reject only on the claimed row", async () => {
    render(React.createElement(PlanPaymentsPage));
    const rows = await screen.findAllByTestId(/plan-invoice-/);
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual([`plan-invoice-${claimed.id}`, `plan-invoice-${open.id}`]);
    expect(rows[0].textContent).toContain("Gül Hədiyyə");
    expect(rows[0].textContent).toContain("49.00 AZN");
    expect(rows[1].textContent).toContain("kitab");
    expect(rows[0].querySelectorAll("button").length).toBe(2);
    expect(rows[1].querySelectorAll("button").length).toBe(1);
  });

  it("asks once more before confirming, then posts confirm and reloads", async () => {
    render(React.createElement(PlanPaymentsPage));
    const [row] = await screen.findAllByTestId(/plan-invoice-/);
    fireEvent.click(row.querySelector("button") as HTMLButtonElement);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(await screen.findByText("Platform.planPayments.yesConfirm"));
    await screen.findByRole("status");
    expect(calls).toContainEqual({ path: `/platform/plan-invoices/${claimed.id}/confirm`, method: "POST" });
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("status=claimed")).length).toBe(2));
  });

  it("shows the already-decided error on a 409 and reloads", async () => {
    render(React.createElement(PlanPaymentsPage));
    const [row] = await screen.findAllByTestId(/plan-invoice-/);
    fireEvent.click(row.querySelectorAll("button")[1] as HTMLButtonElement);
    fireEvent.click(await screen.findByText("Platform.planPayments.yesReject"));
    expect((await screen.findByRole("alert")).textContent).toBe("Platform.planPayments.errorAlreadyDecided");
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("status=claimed")).length).toBe(2));
  });

  it("shows a load error when the list cannot be read", async () => {
    mocks.platformFetch.mockImplementation(async () => json({ error: "Forbidden" }, 403));
    render(React.createElement(PlanPaymentsPage));
    expect((await screen.findByRole("alert")).textContent).toBe("Platform.planPayments.loadFailed");
  });
});
