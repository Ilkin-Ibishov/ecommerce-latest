import { describe, it, expect, vi, beforeEach } from "vitest";

// #367: a notification belongs to the request's store. It is no longer found from the order with a header-less
// client, and never falls back to the first store.
const mocks = vi.hoisted(() => ({
  scopes: [] as unknown[],
  inserted: [] as Record<string, unknown>[],
  sendStatus: vi.fn(async (_storeId: string) => ({ ok: true })),
  invoiceStore: null as string | null,
  rpc: vi.fn(async () => ({ data: { store_id: "x" }, error: null })),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: (scope: unknown) => {
    mocks.scopes.push(scope);
    return {
      rpc: mocks.rpc,
      from: () => ({
        insert: (row: Record<string, unknown>) => {
          mocks.inserted.push(row);
          return { select: () => ({ single: async () => ({ data: { id: "n1" }, error: null }) }) };
        },
        update: () => ({ eq: async () => ({ error: null }) }),
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: mocks.invoiceStore ? { store_id: mocks.invoiceStore } : null, error: null }),
          }),
        }),
      }),
    };
  },
}));
vi.mock("../../src/lib/whatsapp", () => ({
  sendWhatsAppStatusUpdate: mocks.sendStatus,
  sendWhatsAppOwnerDeliveryFailed: vi.fn(async () => ({ ok: true })),
}));

import { queueNotification } from "../../src/lib/notifications";
import { confirmInvoice } from "../../src/lib/platform/plan-invoices";
import { PLATFORM_SCOPE } from "../../src/lib/service-scope";

const STORE = "0b5e7c1a-1111-4abc-8def-000000000367";

beforeEach(() => {
  mocks.scopes.length = 0;
  mocks.inserted.length = 0;
  mocks.sendStatus.mockClear();
  mocks.rpc.mockClear();
  mocks.invoiceStore = null;
});

describe("queueNotification (#367)", () => {
  it("writes and sends under the store it is given", async () => {
    await queueNotification({
      storeId: STORE,
      type: "status_changed",
      recipient: "+994501112233",
      payload: { order_id: "o1", status: "shipped" },
    });
    expect(mocks.scopes).toEqual([STORE]);
    expect(mocks.inserted[0]?.store_id).toBe(STORE);
    expect(mocks.sendStatus.mock.calls[0]?.[0]).toBe(STORE);
  });
});

describe("confirmInvoice (#367)", () => {
  it("runs the confirm under the invoice's own store", async () => {
    mocks.invoiceStore = STORE;
    await confirmInvoice("inv-1", "service", new Date("2026-12-31T00:00:00Z"));
    expect(mocks.scopes).toEqual([PLATFORM_SCOPE, STORE]);
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_plan_invoice", expect.objectContaining({ p_invoice_id: "inv-1" }));
  });

  it("answers not found (ST150) without calling the RPC when there is no such invoice", async () => {
    await expect(confirmInvoice("missing", "service", new Date())).rejects.toMatchObject({ code: "ST150" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
