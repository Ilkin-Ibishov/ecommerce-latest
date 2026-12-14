/**
 * Storefront and sign-up routes reject bad request bodies through the schemas generated from
 * lib/api-spec/openapi.yaml, with a 400 and before any database write or OTP check.
 * Real routers on an ephemeral express app; auth, rate limits and the database are faked.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => {
  const writes: string[] = [];
  const WRITES = new Set(["insert", "update", "upsert", "delete", "rpc"]);
  const row = { id: "00000000-0000-4000-8000-0000000000aa" };
  // Any query chain resolves to one row; write calls are recorded so a test can prove none ran.
  const chain = (): unknown => new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown) => ok({ data: row, error: null });
      return (..._args: unknown[]) => {
        if (WRITES.has(String(prop))) writes.push(String(prop));
        return chain();
      };
    },
  });
  const pass = (_req: unknown, _res: unknown, next: () => void) => next();
  return { writes, db: chain(), pass, verifyOTP: vi.fn(), requestOTP: vi.fn() };
});

vi.mock("../../../api-server/src/middlewares/requireUser", () => ({
  requireUser: (req: Request, _res: Response, next: NextFunction) => {
    (req as unknown as { authUser: { id: string } }).authUser = { id: "00000000-0000-4000-8000-000000000001" };
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/rateLimits", () => ({
  authRateLimit: h.pass, authPhoneRateLimit: h.pass, orderRateLimit: h.pass, couponValidateRateLimit: h.pass,
}));
vi.mock("../../../api-server/src/middlewares/ip-block", () => ({ ipBlockGuard: h.pass }));
vi.mock("../../../api-server/src/middlewares/platformStatus", () => ({ platformStatus: () => h.pass }));
vi.mock("../../../api-server/src/lib/store-db", async (orig) => ({ ...(await orig<object>()), storeDb: () => h.db }));
vi.mock("../../../api-server/src/lib/supabase", async (orig) => ({ ...(await orig<object>()), getAdminSupabase: () => h.db }));
vi.mock("../../../api-server/src/lib/otp", async (orig) => ({ ...(await orig<object>()), verifyOTP: h.verifyOTP, requestOTP: h.requestOTP }));
vi.mock("../../../api-server/src/lib/whatsapp", () => ({ sendWhatsAppOTP: vi.fn() }));
vi.mock("../../../api-server/src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../../api-server/package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  const routers = await Promise.all([
    import("../../../api-server/src/routes/cart"),
    import("../../../api-server/src/routes/coupons"),
    import("../../../api-server/src/routes/comments"),
    import("../../../api-server/src/routes/wishlist"),
    import("../../../api-server/src/routes/products"),
    import("../../../api-server/src/routes/public-signup"),
    import("../../../api-server/src/routes/auth"),
  ]);
  for (const r of routers) app.use("/api", r.default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.writes.length = 0;
  h.verifyOTP.mockReset();
  h.requestOTP.mockReset();
  process.env.PLATFORM_DOMAIN = "example.test";
});

async function post(path: string, body: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const PRODUCT = "00000000-0000-4000-8000-000000000010";
const SIGNUP = { phone: "+994501234567", code: "123456", name: "Test Shop", slug: "test-shop", accepted_terms: true };

const cases: Array<[string, string, unknown]> = [
  ["cart merge without session_id", "/cart/merge", {}],
  ["cart merge with an object session_id", "/cart/merge", { session_id: { $ne: null } }],
  ["cart merge with a 101-character session_id", "/cart/merge", { session_id: "s".repeat(101) }],
  ["coupon with a numeric code", "/coupons/validate", { code: 123, subtotal: 10 }],
  ["coupon without a subtotal", "/coupons/validate", { code: "SAVE10" }],
  ["coupon with a negative subtotal", "/coupons/validate", { code: "SAVE10", subtotal: -5 }],
  ["coupon with a blank code", "/coupons/validate", { code: "   ", subtotal: 10 }],
  ["comment of 2001 characters", `/products/${PRODUCT}/comments`, { content: "a".repeat(2001) }],
  ["comment with rating 6", `/products/${PRODUCT}/comments`, { content: "Nice", rating: 6 }],
  ["comment with a string rating", `/products/${PRODUCT}/comments`, { content: "Nice", rating: "5" }],
  ["wishlist with a non-UUID product", "/wishlist", { product_id: "abc" }],
  ["prices with 51 ids", "/products/prices", { product_ids: Array.from({ length: 51 }, () => PRODUCT) }],
  ["prices with an empty list", "/products/prices", { product_ids: [] }],
  ["prices with a non-UUID id", "/products/prices", { product_ids: ["1 OR 1=1"] }],
  ["signup OTP with a foreign phone", "/public/signup/otp", { phone: "+15551234567" }],
  ["signup with a 5-digit code", "/public/signup", { ...SIGNUP, code: "12345" }],
  ["signup with a 201-character name", "/public/signup", { ...SIGNUP, name: "n".repeat(201) }],
];

describe("public routes reject bad bodies before touching the database", () => {
  it.each(cases)("%s → 400", async (_label, path, body) => {
    const res = await post(path, body);
    expect(res.status).toBe(400);
    expect(h.writes).toEqual([]);
    expect(h.verifyOTP).not.toHaveBeenCalled();
    expect(h.requestOTP).not.toHaveBeenCalled();
  });

  it("signup keeps its terms_required answer for a terms value of the wrong type", async () => {
    const res = await post("/public/signup", { ...SIGNUP, accepted_terms: "true" });
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe("terms_required");
  });

  it("signup reports a slug over 63 characters as an invalid slug", async () => {
    const res = await post("/public/signup", { ...SIGNUP, slug: "s".repeat(64) });
    expect(res.body).toEqual({ error: "Invalid slug", reason: "invalid" });
  });

  it("OTP verify keeps 'Phone and code are required' for a null code and treats a bad code as invalid", async () => {
    expect((await post("/auth/otp/verify", { phone: "+994551112233", code: null })).body)
      .toEqual({ error: "Phone and code are required" });
    expect((await post("/auth/otp/verify", { phone: "+994551112233", code: "12ab56" })).body)
      .toEqual({ error: "Verification failed", reason: "invalid_code" });
    expect(h.verifyOTP).not.toHaveBeenCalled();
  });
});
