import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  teamAccessSpy: vi.fn(),
  usersSelectSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  role: "admin" as "admin" | "staff" | "customer",
  releaseUpdateResult: { data: null as Record<string, unknown> | null, error: null as { code?: string; message: string } | null },
  releaseSelectResult: { data: null as Record<string, unknown> | null, error: null as { code?: string; message: string } | null },
}));

vi.mock("../../src/lib/supabase", async () => {
  // #538: requireTeam reads the role and keys with one get_team_access call (helpers/team-mock).
  const { teamAccess } = await import("./helpers/team-mock");
  return {
  getSupabase: () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "actor-1" } }, error: null }) } }),
  getAdminSupabase: () => ({
    rpc: (fn: string, ...args: unknown[]) =>
      (fn === "get_team_access"
        ? (mocks.teamAccessSpy(args[0]), { maybeSingle: async () => teamAccess(mocks.role) })
        : (mocks.rpcSpy as (...a: unknown[]) => unknown)(fn, ...args)),
    from: (table: string) => {
      if (table === "users") {
        return {
          select: (cols: string) => {
            mocks.usersSelectSpy(cols);
            return {
              // chainable: the store scope adds a second .eq("store_id", ...)
              eq: () => {
                const q: Record<string, unknown> = {
                  single: async () => ({ data: { role: mocks.role }, error: null }),
                  maybeSingle: async () => ({ data: { role: mocks.role }, error: null }),
                };
                q.eq = () => q;
                return q;
              },
            };
          },
        };
      }
      if (table === "reservations_view") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain, // S4: the holds list leaves out order holds
          or: () => chain,
          order: () => chain,
          range: () => chain,
          then: (resolve: (v: unknown) => void) => resolve({ data: [], count: 0, error: null }),
        };
        return chain;
      }
      if (table === "reservations") {
        return {
          // store_id, id and status filters: three eq steps
          update: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => mocks.releaseUpdateResult }) }) }) }) }),
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => mocks.releaseSelectResult }) }) }),
        };
      }
      return {};
    },
  }),
};
});

vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import reservationsRouter from "../../src/routes/admin/reservations";

interface MockLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function callRoute(
  method: string,
  routePath: string,
  options?: { params?: Record<string, string>; body?: Record<string, unknown> },
) {
  const stack = (reservationsRouter as unknown as { stack: MockLayer[] }).stack;
  const layer = stack.find((l) => l.route?.path === routePath && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Route not found: ${method} ${routePath}`);
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { jsonBody = body; return this; },
  };
  const req = {
    headers: { authorization: "Bearer test-token" },
    store: { id: "s1", slug: "s", status: "active" },
    params: options?.params ?? {},
    query: {},
    body: options?.body ?? {},
  };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status: statusCode, json: jsonBody as Record<string, unknown> };
}

describe("API-002 / ORD-005 / API-005: Admin reservations router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = "admin";
    mocks.releaseUpdateResult = { data: null, error: null };
    mocks.releaseSelectResult = { data: null, error: null };
  });

  it("API-002: GET /admin/reservations uses the shared team guard: one get_team_access call, no users read (#538)", async () => {
    mocks.role = "staff";
    const res = await callRoute("GET", "/admin/reservations");
    expect(res.status).toBe(200);
    expect(mocks.teamAccessSpy).toHaveBeenCalledWith({ p_user: "actor-1" });
    expect(mocks.usersSelectSpy).not.toHaveBeenCalled();
  });

  it("ORD-005 / API-005: POST /admin/reservations calls create_reservation RPC and maps ST014 to 409", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST014", message: "ST014: Insufficient available stock" } });
    const res = await callRoute("POST", "/admin/reservations", {
      body: {
        variant_id: "00000000-0000-4000-8000-000000000001",
        quantity: 1,
        customer_name: "Aysel",
        customer_phone: "+994501112233",
        agreed_price: 50,
        paid_amount: 10,
      },
    });
    expect(res.status).toBe(409);
    expect(mocks.rpcSpy).toHaveBeenCalledWith(
      "create_reservation",
      expect.objectContaining({ p_variant_id: "00000000-0000-4000-8000-000000000001", p_actor_id: "actor-1" }),
    );
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("ORD-005 / API-005: POST /admin/reservations/:id/payment uses atomic RPC and writes audit log", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: { id: "res-1", status: "active", agreed_price: 100, paid_amount: 40 },
      error: null,
    });
    const res = await callRoute("POST", "/admin/reservations/:id/payment", {
      params: { id: "res-1" },
      body: { amount: 20 },
    });
    expect(res.status).toBe(200);
    expect(res.json.paid_amount).toBe(40);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("record_reservation_payment", {
      p_reservation_id: "res-1",
      p_amount: 20,
      p_actor_id: "actor-1",
      // S7: a payment with no method given is cash.
      p_payment_method: "cash",
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "record_reservation_payment", entityId: "res-1" }),
    );
  });

  it("API-005: POST /admin/reservations/:id/payment maps overpayment ST019 to 409", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST019", message: "Exceeds remaining balance" } });
    const res = await callRoute("POST", "/admin/reservations/:id/payment", {
      params: { id: "res-1" },
      body: { amount: 999 },
    });
    expect(res.status).toBe(409);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("API-005 / ORD-005: PATCH /admin/reservations/:id/price uses atomic RPC and writes audit log", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: { id: "res-1", status: "active", agreed_price: 120, paid_amount: 40 },
      error: null,
    });
    const res = await callRoute("PATCH", "/admin/reservations/:id/price", {
      params: { id: "res-1" },
      body: { agreed_price: 120 },
    });
    expect(res.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("update_reservation_price", {
      p_reservation_id: "res-1",
      p_agreed_price: 120,
      p_actor_id: "actor-1",
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_reservation_price", entityId: "res-1" }),
    );
  });

  it("ORD-005: POST /admin/reservations/:id/fulfil and release map errors and write audit on success", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST015", message: "Shortfall" } });
    const fulfilErr = await callRoute("POST", "/admin/reservations/:id/fulfil", {
      params: { id: "res-1" },
      body: { final_payment: 0 },
    });
    expect(fulfilErr.status).toBe(400);

    mocks.releaseUpdateResult = { data: null, error: null };
    mocks.releaseSelectResult = { data: { id: "res-1", status: "released" }, error: null };
    const conflict = await callRoute("POST", "/admin/reservations/:id/release", {
      params: { id: "res-1" },
      body: { release_reason: "refunded" },
    });
    expect(conflict.status).toBe(409);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();

    mocks.releaseUpdateResult = { data: { id: "res-1", status: "released", release_reason: "refunded" }, error: null };
    const ok = await callRoute("POST", "/admin/reservations/:id/release", {
      params: { id: "res-1" },
      body: { release_reason: "refunded" },
    });
    expect(ok.status).toBe(200);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "release_reservation", entityId: "res-1" }),
    );
  });
});
