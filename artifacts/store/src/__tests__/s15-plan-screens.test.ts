// @vitest-environment jsdom
// S15 plan, onboarding and paused-store screens (docs/rules/07-plans-and-trial.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin", vi.fn()],
}));
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");

import { AdminApiError } from "@/lib/admin-fetch";
import PlanPage from "@/pages/admin/PlanPage";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";
import { OPEN_WHEN_PAUSED } from "@/components/StoreHostGate";

const plans = [
  { id: "start", monthly: 19, yearly: 190, points: 1, limits: { products: 200, staff: 2 }, own_domain: false },
  { id: "business", monthly: 49, yearly: 490, points: 1, limits: { products: 1000, staff: 5 }, own_domain: false },
  { id: "pro", monthly: 99, yearly: 990, points: 3, limits: { products: null, staff: 15 }, own_domain: true },
];
const paused = {
  plans, year_months_charged: 10, claim_grace_days: 3, bank_details: "Bank X\nIBAN AZ00TEST", usage: { products: 12, staff_seats: 1 },
  state: "paused", pause_reason: "trial_ended", plan: null, limits: { products: 1000, staff: 5 }, own_domain: { allowed: false, until: null },
  pending_invoice: { id: "inv-1", plan: "start", billing_interval: "monthly", amount: 19, status: "open", claim_deadline: null },
};

function route(handlers: Record<string, (init?: RequestInit) => unknown>) {
  mocks.adminJson.mockImplementation(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const h = handlers[key];
    if (!h) throw new Error(`unexpected ${key}`);
    return h(init);
  });
}

beforeEach(() => {
  mocks.adminJson.mockReset();
});
afterEach(cleanup);

describe("PlanPage", () => {
  it("shows why the store is paused, the bank details, and sends I paid", async () => {
    const paid = vi.fn(() => ({ data: { invoice: { ...paused.pending_invoice, status: "claimed" } } }));
    route({
      "GET /api/admin/plan": () => ({ data: paused }),
      "GET /api/admin/domain": () => ({ data: { allowed: false, records: [] } }),
      "POST /api/admin/plan/invoices/inv-1/paid": paid,
    });
    render(React.createElement(PlanPage));
    expect(await screen.findByText("Admin.Plan.pause_trial_ended")).toBeTruthy();
    expect(screen.getByText(/IBAN AZ00TEST/)).toBeTruthy();
    fireEvent.click(screen.getByText("Admin.Plan.paid"));
    await waitFor(() => expect(paid).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Admin.Plan.paidDone")).toBeTruthy();
  });

  it("explains a refused move to a smaller plan", async () => {
    route({
      "GET /api/admin/plan": () => ({ data: { ...paused, pending_invoice: null } }),
      "GET /api/admin/domain": () => ({ data: { allowed: false, records: [] } }),
      "POST /api/admin/plan/choose": () => {
        throw new AdminApiError("over", 409, { body: { error: "over_new_limit", resource: "products", limit: 200, usage: 250 } });
      },
    });
    render(React.createElement(PlanPage));
    const buttons = await screen.findAllByText("Admin.Plan.select");
    fireEvent.click(buttons[0]);
    expect(await screen.findByText("Admin.Plan.overLimit")).toBeTruthy();
  });
});

describe("PlanPage after the audit", () => {
  it("says a claimed transfer is being checked, and points to the own-domain page", async () => {
    const none = {
      ...paused, state: "none", pause_reason: null, limits: null, own_domain: { allowed: true, until: null },
      pending_invoice: { ...paused.pending_invoice, status: "claimed", claimed_at: "2026-12-13T10:00:00Z" },
    };
    route({
      "GET /api/admin/plan": () => ({ data: none }),
      "GET /api/admin/domain": () => ({ data: { allowed: true, domain: null, records: [] } }),
    });
    render(React.createElement(PlanPage));
    expect(await screen.findByText("Admin.Plan.invoiceClaimed")).toBeTruthy();
    expect(screen.queryByText("Admin.Plan.paid")).toBeNull();
    expect(screen.getByText("Admin.Domain.planLinkAction").closest("a")?.getAttribute("href")).toBe("/admin/domain");
    expect(screen.queryByText("Admin.Domain.add")).toBeNull();
  });

  it("reloads the plan when a choice is refused as out of date", async () => {
    const load = vi.fn(() => ({ data: { ...paused, pending_invoice: null } }));
    route({
      "GET /api/admin/plan": load,
      "GET /api/admin/domain": () => ({ data: { allowed: false, records: [] } }),
      "POST /api/admin/plan/choose": () => { throw new AdminApiError("dup", 409, { body: { error: "invoice_pending" } }); },
    });
    render(React.createElement(PlanPage));
    fireEvent.click((await screen.findAllByText("Admin.Plan.select"))[0]);
    expect(await screen.findByText("Admin.Plan.invoicePending")).toBeTruthy();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});

describe("OnboardingChecklist", () => {
  it("lists open steps with links and hides when everything is done", async () => {
    route({ "GET /api/admin/onboarding": () => ({ data: { done: false, steps: [
      { id: "first_product", status: "todo" }, { id: "whatsapp_sender", status: "done" }, { id: "delivery_methods", status: "todo" },
    ] } }) });
    render(React.createElement(OnboardingChecklist));
    const link = await screen.findByText("Admin.Onboarding.step_first_product");
    expect(link.closest("a")?.getAttribute("href")).toBe("/admin/products/new");
    const deliveryLink = screen.getByText("Admin.Onboarding.step_delivery_methods");
    expect(deliveryLink.closest("a")?.getAttribute("href")).toBe("/admin/settings?tab=delivery");
    cleanup();
    route({ "GET /api/admin/onboarding": () => ({ data: { done: true, steps: [] } }) });
    const { container } = render(React.createElement(OnboardingChecklist));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});

describe("paused storefront", () => {
  it("keeps admin, order tracking and policy pages open", () => {
    for (const p of ["/admin", "/admin/plan", "/az/orders/AB12", "/ru/policies/returns", "/en/page/about"]) expect(OPEN_WHEN_PAUSED.test(p)).toBe(true);
    for (const p of ["/az", "/az/products", "/az/checkout", "/administrator"]) expect(OPEN_WHEN_PAUSED.test(p)).toBe(false);
  });
});
