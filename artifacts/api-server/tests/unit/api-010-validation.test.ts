import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  sendWhatsAppTestMessageSpy: vi.fn(),
}));

// S12: category writes and review moderation are open to sellers, so any team member with the key reaches these routes.
// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's session mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/whatsapp", () => ({
  sendWhatsAppTestMessage: mocks.sendWhatsAppTestMessageSpy,
  isWhatsAppConfigured: () => true,
  getWhatsAppInstance: () => "test",
}));
vi.mock("../../src/lib/notifications", () => ({
  queueNotification: vi.fn(async () => {}),
  retryExistingNotification: vi.fn(async () => ({ ok: true, status: "sent" })),
}));
vi.mock("../../src/lib/rpc", () => ({
  setOrderStatus: vi.fn(),
  setProductStockSafe: vi.fn(),
}));

import ordersRouter from "../../src/routes/admin/orders";
import couponsRouter from "../../src/routes/admin/coupons";
import settingsRouter from "../../src/routes/admin/settings";
import commentsRouter from "../../src/routes/admin/comments";
import whatsappRouter from "../../src/routes/admin/whatsapp";
import productsRouter from "../../src/routes/admin/products";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }>;
  };
}

async function invoke(
  router: unknown,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  opts: { params?: Record<string, string>; query?: Record<string, string>; body?: unknown } = {},
) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} missing`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = {
    method: method.toUpperCase(),
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: opts.body ?? {},
    headers: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
    send(p: unknown) { body = p; sent = true; return this; },
    setHeader: vi.fn(),
  } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

describe("API-010: admin input validation boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ order: () => ({ data: [], error: null }) }),
      }),
    };
  });

  it("GET /admin/orders/export returns 400 for invalid ?from=abc or ?to=bad", async () => {
    const rFrom = await invoke(ordersRouter, "get", "/admin/orders/export", { query: { from: "abc" } });
    expect(rFrom.status).toBe(400);

    const rTo = await invoke(ordersRouter, "get", "/admin/orders/export", { query: { to: "not-a-date" } });
    expect(rTo.status).toBe(400);
  });

  it("POST /admin/coupons rejects percentage > 100, empty code, and expires_at <= starts_at", async () => {
    const rPct = await invoke(couponsRouter, "post", "/admin/coupons", {
      body: { code: "BIG", discount_type: "percentage", discount_value: 150 },
    });
    expect(rPct.status).toBe(400);

    const rEmpty = await invoke(couponsRouter, "post", "/admin/coupons", {
      body: { code: "   ", discount_type: "fixed", discount_value: 10 },
    });
    expect(rEmpty.status).toBe(400);

    const rDates = await invoke(couponsRouter, "post", "/admin/coupons", {
      body: {
        code: "WINTER",
        discount_type: "fixed",
        discount_value: 10,
        starts_at: "2026-12-10T00:00:00Z",
        expires_at: "2026-12-09T00:00:00Z",
      },
    });
    expect(rDates.status).toBe(400);
  });

  it("PATCH /admin/settings rejects unknown keys and non-integer signal settings with 400", async () => {
    const rUnknown = await invoke(settingsRouter, "patch", "/admin/settings", {
      body: { rogue_key: "anything" },
    });
    expect(rUnknown.status).toBe(400);

    const rBadInt = await invoke(settingsRouter, "patch", "/admin/settings", {
      body: { dead_stock_days: "not-a-number" },
    });
    expect(rBadInt.status).toBe(400);
  });

  it("PATCH /admin/settings writes staff_earnings_enabled false and rejects any other value", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    mocks.mockAdmin = { from: () => ({ upsert }) };

    const saved = await invoke(settingsRouter, "patch", "/admin/settings", {
      body: { staff_earnings_enabled: "false" },
    });
    expect(saved.status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(
      [expect.objectContaining({ key: "staff_earnings_enabled", value: "false" })],
      { onConflict: "store_id,key" },
    );

    expect((await invoke(settingsRouter, "patch", "/admin/settings", {
      body: { staff_earnings_enabled: "true" },
    })).status).toBe(200);
    expect((await invoke(settingsRouter, "patch", "/admin/settings", {
      body: { staff_earnings_enabled: "off" },
    })).status).toBe(400);
  });

  it("PATCH /admin/comments/:id requires boolean approved", async () => {
    const res = await invoke(commentsRouter, "patch", "/admin/comments/:id", {
      params: { id: "c-1" },
      body: { approved: "false" },
    });
    expect(res.status).toBe(400);
  });

  it("POST /admin/whatsapp/test validates Azerbaijan phone number", async () => {
    const bad = await invoke(whatsappRouter, "post", "/admin/whatsapp/test", {
      body: { phone: "+15551234567" },
    });
    expect(bad.status).toBe(400);
    expect(mocks.sendWhatsAppTestMessageSpy).not.toHaveBeenCalled();

    mocks.sendWhatsAppTestMessageSpy.mockResolvedValueOnce({ ok: true });
    const ok = await invoke(whatsappRouter, "post", "/admin/whatsapp/test", {
      body: { phone: "050 123 45 67" },
    });
    expect(ok.status).toBe(200);
    expect(mocks.sendWhatsAppTestMessageSpy).toHaveBeenCalledWith(undefined, "+994501234567");
  });

  it("PATCH /admin/products/bulk-flag rejects >200 ids with 400", async () => {
    const tooMany = Array.from({ length: 201 }, (_, i) => `id-${i}`);
    const res = await invoke(productsRouter, "patch", "/admin/products/bulk-flag", {
      body: { ids: tooMany, field: "is_featured", value: true },
    });
    expect(res.status).toBe(400);
  });
});
