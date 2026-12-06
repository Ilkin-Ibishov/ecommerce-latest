// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import ReservationsPage from "@/pages/admin/ReservationsPage";

vi.mock("@/lib/i18n/context", async () => {
  // The admin UI runs in English by default: render the real English dictionary.
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { role: "admin" }, error: null }) }) }) }),
  }),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? React.createElement("div", { "data-testid": "dialog" }, children) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement("h2", null, children),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const ACTIVE_RES = {
  id: "res-1",
  reservation_number: "RES-001",
  customer_name: "Aysel",
  customer_phone: "+994501112233",
  agreed_price: 100,
  paid_amount: 30,
  quantity: 1,
  status: "active",
  effective_status: "active",
  created_at: new Date().toISOString(),
  expires_at: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("confirm", () => true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("ORD-005: ReservationsPage in-flight button disabling", () => {
  it("disables Record Payment button while payment request is pending to prevent double submit", async () => {
    let resolvePayment!: (r: Response) => void;
    const pendingPayment = new Promise<Response>((resolve) => { resolvePayment = resolve; });

    mocks.adminFetchSpy.mockImplementation((url: string) => {
      if (url.includes("/payment")) return pendingPayment;
      return Promise.resolve(jsonResponse([ACTIVE_RES]));
    });

    render(React.createElement(ReservationsPage));
    fireEvent.click(await screen.findByRole("button", { name: /^Pay$/i }));

    const submitBtn = (await screen.findByRole("button", { name: /Record Payment/i })) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);
    await waitFor(() => expect(submitBtn.disabled).toBe(true));

    fireEvent.click(submitBtn);
    expect(mocks.adminFetchSpy.mock.calls.filter((c) => String(c[0]).includes("/payment")).length).toBe(1);

    resolvePayment(jsonResponse({ id: "res-1", paid_amount: 100 }));
    await waitFor(() => expect(screen.queryByText("Record Partial Payment")).toBeNull());
  });

  it("disables Pay & Collect and Pay while fulfilment is pending and shows failure alert", async () => {
    let resolveFulfil!: (r: Response) => void;
    const pendingFulfil = new Promise<Response>((resolve) => { resolveFulfil = resolve; });

    mocks.adminFetchSpy.mockImplementation((url: string) => {
      if (url.includes("/fulfil")) return pendingFulfil;
      return Promise.resolve(jsonResponse([ACTIVE_RES]));
    });

    render(React.createElement(ReservationsPage));
    const fulfilBtn = (await screen.findByRole("button", { name: /Pay & Collect/i })) as HTMLButtonElement;
    const payBtn = screen.getByRole("button", { name: /^Pay$/i }) as HTMLButtonElement;

    fireEvent.click(fulfilBtn);
    await waitFor(() => expect(fulfilBtn.disabled).toBe(true));
    expect(payBtn.disabled).toBe(true);

    fireEvent.click(fulfilBtn);
    expect(mocks.adminFetchSpy.mock.calls.filter((c) => String(c[0]).includes("/fulfil")).length).toBe(1);

    resolveFulfil(jsonResponse({ error: "Already fulfilled" }, 409));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Already fulfilled");
    expect(fulfilBtn.disabled).toBe(false);
  });

  it("rounds shortfall and payment max to 2 decimals to avoid float drift", async () => {
    mocks.adminFetchSpy.mockResolvedValue(
      jsonResponse([{ ...ACTIVE_RES, agreed_price: 10.3, paid_amount: 10.1 }]),
    );

    render(React.createElement(ReservationsPage));
    fireEvent.click(await screen.findByRole("button", { name: /^Pay$/i }));

    const input = (await screen.findByLabelText("Payment Amount (AZN)")) as HTMLInputElement;
    expect(input.value).toBe("0.2");
    expect(input.max).toBe("0.2");
  });
});
