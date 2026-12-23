import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";

const h = vi.hoisted(() => ({
  provisioning: vi.fn(),
  inserted: [] as string[],
  rows: {} as Record<string, unknown>,
}));

vi.mock("../../src/lib/otp", () => ({
  validateAzPhone: () => true,
  checkRateLimit: async () => ({ allowed: true }),
  createOTP: async () => "123456",
  requestOTP: async () => ({ allowed: true, code: "123456" }),
  verifyOTP: async () => ({ valid: true }),
}));
vi.mock("../../src/lib/whatsapp", () => ({ sendWhatsAppOTP: async () => undefined }));
vi.mock("../../src/middlewares/rateLimits", () => ({
  authRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
  authPhoneRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
}));
vi.mock("../../src/middlewares/ip-block", () => ({ ipBlockGuard: (_q: unknown, _s: unknown, n: () => void) => n() }));
vi.mock("../../src/lib/platform/provision-steps", () => ({ buildSteps: () => ({}) }));
vi.mock("../../src/lib/platform/provision", () => ({ runProvisioning: h.provisioning }));
vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => ({
      insert: (row: unknown) => {
        h.inserted.push(table);
        h.rows[table] = row;
        const res = { data: { id: "11111111-1111-4111-8111-111111111111" }, error: null };
        return { select: () => ({ single: async () => res }), then: (f: (v: unknown) => unknown) => f({ error: null }) };
      },
      delete: () => ({ eq: async () => ({}) }),
    }),
  }),
}));

import router from "../../src/routes/public-signup";
import { TERMS_VERSION } from "../../src/lib/signup-rules";
import { readJson } from "../helpers/http.js";

let server: Server;
let base: string;
const body = JSON.stringify({ phone: "+994501234567", code: "123456", name: "Test Shop", slug: "test-shop", accepted_terms: true });
const post = () => fetch(`${base}/public/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body });

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as unknown as { log: unknown }).log = { error: () => undefined }; next(); });
  app.use(router);
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
beforeEach(() => {
  h.provisioning.mockReset();
  h.inserted.length = 0;
  h.rows = {};
  process.env.PLATFORM_DOMAIN = "example.test";
  delete process.env.MULTI_TENANT_ACTIVATION;
});

describe("POST /public/signup activation", () => {
  it("only reserves while the activation flag is off", async () => {
    const r = await post();
    expect(r.status).toBe(201);
    expect((await readJson(r)).status).toBe("provisioning");
    expect(h.provisioning).not.toHaveBeenCalled();
  });
  it("returns active when provisioning succeeds with the flag on", async () => {
    process.env.MULTI_TENANT_ACTIVATION = "1";
    h.provisioning.mockResolvedValue({ done: [], skipped: [], held: [] });
    const r = await post();
    expect((await readJson(r)).status).toBe("active");
    expect(h.provisioning).toHaveBeenCalledWith({}, { activationEnabled: true });
  });
  it("keeps the reservation and answers 201 when a step fails", async () => {
    process.env.MULTI_TENANT_ACTIVATION = "1";
    h.provisioning.mockResolvedValue({ done: [], skipped: [], held: [], failed: { step: "owner", error: "x" } });
    const r = await post();
    expect(r.status).toBe(201);
    expect((await readJson(r)).status).toBe("provisioning");
  });
  it("keeps the reservation when provisioning throws", async () => {
    process.env.MULTI_TENANT_ACTIVATION = "1";
    h.provisioning.mockRejectedValue(new Error("boom"));
    const r = await post();
    expect(r.status).toBe(201);
    expect((await readJson(r)).status).toBe("provisioning");
  });
  it("stores the consent time and terms version on the sign-up row", async () => {
    const r = await post();
    expect(r.status).toBe(201);
    const row = h.rows.store_signups as { terms_accepted_at: string; terms_version: string };
    expect(row.terms_version).toBe(TERMS_VERSION);
    expect(Number.isNaN(Date.parse(row.terms_accepted_at))).toBe(false);
  });
  it("refuses a sign-up that did not accept the terms and creates nothing", async () => {
    for (const accepted_terms of [undefined, false, "true", 1]) {
      const b = JSON.stringify({ phone: "+994501234567", code: "123456", name: "Test Shop", slug: "test-shop", accepted_terms });
      const r = await fetch(`${base}/public/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: b });
      expect(r.status).toBe(400);
      expect((await readJson(r)).reason).toBe("terms_required");
    }
    expect(h.inserted).toEqual([]);
  });
});
