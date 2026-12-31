import { describe, it, expect, vi, beforeEach } from "vitest";
import { PLATFORM_SCOPE } from "../../src/lib/service-scope";

// #367: a platform confirm or reject names only the invoice. Its store is read first, and the write runs under
// that store's client, so the database's store guard sees it.
const mocks = vi.hoisted(() => ({
  scopes: [] as unknown[],
  invoiceStore: null as string | null,
  updated: vi.fn(),
  rpc: vi.fn(async () => ({ data: { store_id: "x" }, error: null })),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: (scope: unknown) => {
    mocks.scopes.push(scope);
    const row = { data: { id: "inv-1", status: "rejected" }, error: null };
    const chain: Record<string, unknown> = {
      eq: () => chain,
      in: () => chain,
      select: () => chain,
      maybeSingle: async () => row,
    };
    return {
      rpc: mocks.rpc,
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: mocks.invoiceStore ? { store_id: mocks.invoiceStore } : null, error: null }),
          }),
        }),
        update: (values: unknown) => {
          mocks.updated(values);
          return chain;
        },
      }),
    };
  },
}));

import { confirmInvoice, rejectInvoice } from "../../src/lib/platform/plan-invoices";

const STORE = "0b5e7c1a-1111-4abc-8def-000000000367";
const NOW = new Date("2026-12-31T00:00:00Z");

beforeEach(() => {
  mocks.scopes.length = 0;
  mocks.invoiceStore = null;
  mocks.updated.mockClear();
  mocks.rpc.mockClear();
});

describe("confirmInvoice (#367)", () => {
  it("runs the confirm under the invoice's own store", async () => {
    mocks.invoiceStore = STORE;
    await confirmInvoice("inv-1", "service", NOW);
    expect(mocks.scopes).toEqual([PLATFORM_SCOPE, STORE]);
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_plan_invoice", expect.objectContaining({ p_invoice_id: "inv-1" }));
  });

  it("answers not found (ST150) without calling the RPC when there is no such invoice", async () => {
    await expect(confirmInvoice("missing", "service", NOW)).rejects.toMatchObject({ code: "ST150" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("rejectInvoice (#367)", () => {
  it("runs the update under the invoice's own store", async () => {
    mocks.invoiceStore = STORE;
    await expect(rejectInvoice("inv-1", "service", NOW)).resolves.toMatchObject({ id: "inv-1" });
    expect(mocks.scopes).toEqual([PLATFORM_SCOPE, STORE]);
    expect(mocks.updated).toHaveBeenCalledTimes(1);
  });

  it("returns null and writes nothing when there is no such invoice", async () => {
    await expect(rejectInvoice("missing", "service", NOW)).resolves.toBeNull();
    expect(mocks.updated).not.toHaveBeenCalled();
  });
});
