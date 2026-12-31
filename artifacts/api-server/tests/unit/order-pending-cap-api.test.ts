/**
 * Offline Express route tests for POST /api/orders (#440 / F-07):
 * - Ignores body customer_phone and uses verified users.phone in place_order + notification
 * - Accepts request without customer_phone in body when users.phone is verified
 * - Fails closed with 400 verified_phone_required when users.phone is missing
 * - Maps OR014 to 429 too_many_pending_orders
 * - #913: a gift's packaging pick is checked against the shop's current choices before the quote
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => ({
  userPhone: "+994501112233" as string | null,
  replayOrder: null as Record<string, unknown> | null,
  rpcError: null as { code?: string; message?: string } | null,
  quoteCalls: 0,
  quoteInputs: [] as Array<Record<string, unknown>>,
  wrapItem: null as { product_id: string; variant_id: string; quantity: number } | null,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  queuedNotifications: [] as Array<Record<string, unknown>>,
  quoteResult: {
    ok: true as const,
    quote: {
      subtotal: 20,
      discount: 0,
      deliveryFee: 0,
      netGoods: 20,
      total: 20,
      couponId: null,
      items: [{
        product_id: "00000000-0000-4000-8000-000000000010",
        variant_id: "00000000-0000-4000-8000-000000000011",
        quantity: 1,
        product_price_snapshot: 20,
        product_title_snapshot: "Item",
        variant_title_snapshot: "Item",
        sku_snapshot: "SKU-1",
        line_total: 20,
      }],
      delivery: null,
    },
  },
}));

vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: Request, _res: Response, next: NextFunction) => {
    (req as unknown as { authUser: { id: string } }).authUser = { id: "00000000-0000-4000-8000-000000000001" };
    next();
  },
}));
vi.mock("../../src/middlewares/rateLimits", () => ({
  orderRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/services/order-quote", () => ({
  quoteOrder: vi.fn(async (_db: unknown, input: Record<string, unknown>) => { h.quoteCalls += 1; h.quoteInputs.push(input); return h.quoteResult; }),
}));
vi.mock("../../src/services/recipient-wrap", () => ({
  wrapOrderItem: vi.fn(async () => h.wrapItem),
}));
vi.mock("../../src/lib/notifications", () => ({
  queueNotification: vi.fn(async (payload: Record<string, unknown>) => {
    h.queuedNotifications.push(payload);
  }),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

function makeDbMock() {
  const singleNull = { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
  return {
    from(table: string) {
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: h.userPhone === null ? { phone: null } : { phone: h.userPhone },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "orders") {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.replayOrder, error: null }) }) }) };
      }
      return singleNull;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      h.rpcCalls.push({ fn, args });
      if (h.rpcError) return { data: null, error: h.rpcError };
      return { data: args.p_order_id ?? "ok", error: null };
    },
  };
}

vi.mock("../../src/lib/store-db", async (orig) => ({
  ...(await orig<object>()),
  storeDb: () => makeDbMock(),
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void>; admin: unknown }).log = {
      error: () => {}, warn: () => {}, info: () => {}, debug: () => {},
    };
    (req as unknown as { admin: unknown }).admin = makeDbMock();
    next();
  });
  const ordersRouter = await import("../../src/routes/orders");
  app.use("/api", ordersRouter.default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.userPhone = "+994501112233";
  h.replayOrder = null;
  h.rpcError = null;
  h.quoteCalls = 0;
  h.quoteInputs.length = 0;
  h.wrapItem = null;
  h.rpcCalls.length = 0;
  h.queuedNotifications.length = 0;
});

const validOrderBody = {
  items: [{ product_id: "00000000-0000-4000-8000-000000000010", quantity: 1 }],
  customer_name: "Aysel",
  customer_phone: "+994559999999",
  delivery_address: "Nizami 10",
  displayed_total: 20,
};

describe("#440 (F-07) POST /api/orders", () => {
  it("ignores body customer_phone and uses verified users.phone in place_order (no order_confirmed WhatsApp, #615)", async () => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validOrderBody),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { customer_phone: string };
    expect(body.customer_phone).toBe("+994501112233");
    expect(h.rpcCalls[0]?.args.p_customer_phone).toBe("+994501112233");
    expect(h.queuedNotifications).toHaveLength(0);
  });

  it("accepts POST /orders without customer_phone in body when users.phone is verified", async () => {
    const { customer_phone: _omit, ...withoutPhone } = validOrderBody;
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withoutPhone),
    });
    expect(res.status).toBe(201);
    expect(h.rpcCalls[0]?.args.p_customer_phone).toBe("+994501112233");
  });

  it("fails closed with 400 verified_phone_required when users.phone is null", async () => {
    h.userPhone = null;
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validOrderBody),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "verified_phone_required" });
    expect(h.quoteCalls).toBe(0);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("returns 429 too_many_pending_orders when place_order raises OR014", async () => {
    h.rpcError = { code: "OR014", message: "Too many pending orders" };
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validOrderBody),
    });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_pending_orders", code: "OR014" });
  });
});

describe("#913 POST /api/orders with a gift's packaging", () => {
  const giftBody = (wrap_variant_id?: string) => ({
    ...validOrderBody,
    gift: { recipient_name: "Leyla", recipient_phone: "+994505556677", ...(wrap_variant_id ? { wrap_variant_id } : {}) },
  });
  const post = (body: unknown) => fetch(`${baseUrl}/api/orders`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  it("refuses a packaging that is no longer one of the shop's choices, before pricing anything", async () => {
    const res = await post(giftBody("00000000-0000-4000-8000-000000000099"));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "wrap_unavailable" });
    expect(h.quoteCalls).toBe(0);
  });

  it("prices the picked packaging as one more line", async () => {
    h.wrapItem = { product_id: "00000000-0000-4000-8000-000000000020", variant_id: "00000000-0000-4000-8000-000000000021", quantity: 1 };
    const res = await post(giftBody("00000000-0000-4000-8000-000000000021"));
    expect(res.status).toBe(201);
    expect(h.quoteInputs[0]?.wrapItem).toEqual(h.wrapItem);
  });

  it("adds no packaging to a gift without a pick", async () => {
    const res = await post(giftBody());
    expect(res.status).toBe(201);
    expect(h.quoteInputs[0]?.wrapItem).toBeNull();
  });
});
