import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const h = vi.hoisted(() => ({
  authUser: { id: "user-1" } as { id: string } | null,
  authError: null as { message: string } | null,
  adminRow: { user_id: "user-1", mfa_enabled: false } as { user_id: string; mfa_enabled: boolean } | null,
  adminError: null as { message: string } | null,
  sessionRow: {
    id: "sess-1",
    user_id: "user-1",
    mfa_verified: false,
    started_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    ended_at: null,
  } as Record<string, unknown> | null,
  sessionError: null as { message: string } | null,
}));

vi.mock("../../src/lib/observability", () => ({ reportRequestError: vi.fn() }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string) => {
    if (!url) throw new Error("supabaseUrl is required.");
    if (!key) throw new Error("supabaseKey is required.");
    return {
      auth: { getUser: async () => ({ data: { user: h.authUser }, error: h.authError }) },
      from: (table: string) => {
        if (table === "audit_log") return { insert: async () => ({ error: null }) };
        if (table === "platform_admins") {
          return { select: () => ({ eq: () => ({ single: async () => ({ data: h.adminRow, error: h.adminError }) }) }) };
        }
        if (table === "control_plane_sessions") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  order: () => ({
                    limit: () => ({ single: async () => ({ data: h.sessionRow, error: h.sessionError }) }),
                  }),
                }),
              }),
            }),
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };
  },
}));

import { requireSuperAdmin } from "../../src/middlewares/requireSuperAdmin";
import { errorHandler } from "../../src/middlewares/errorHandler";
import planInvoicesRouter from "../../src/routes/platform/plan-invoices";

const ENV_KEYS = ["CONTROL_PLANE_SUPABASE_URL", "CONTROL_PLANE_SUPABASE_ANON_KEY", "CONTROL_PLANE_SUPABASE_SERVICE_KEY"] as const;

function makeMockRes() {
  const res = {
    statusCode: 200,
    headersSent: false,
    body: undefined as unknown,
    status(code: number) { res.statusCode = code; return res; },
    json(payload: unknown) { res.body = payload; res.headersSent = true; return res; },
  };
  return res;
}

describe("requireSuperAdmin", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    process.env.CONTROL_PLANE_SUPABASE_URL = "https://cp.example.supabase.co";
    process.env.CONTROL_PLANE_SUPABASE_ANON_KEY = "anon-key";
    process.env.CONTROL_PLANE_SUPABASE_SERVICE_KEY = "service-key";
    h.authUser = { id: "user-1" };
    h.authError = null;
    h.adminRow = { user_id: "user-1", mfa_enabled: false };
    h.adminError = null;
    h.sessionRow = {
      id: "sess-1", user_id: "user-1", mfa_verified: false,
      started_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), ended_at: null,
    };
    h.sessionError = null;
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it("returns 503 and never calls next when CONTROL_PLANE_SUPABASE_URL is missing", async () => {
    delete process.env.CONTROL_PLANE_SUPABASE_URL;
    const req = { headers: { authorization: "Bearer tok" }, ip: "127.0.0.1" } as unknown as Request;
    const res = makeMockRes();
    const next = vi.fn() as unknown as NextFunction;
    await requireSuperAdmin(req, res as unknown as Response, next);
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: "Control plane is not configured" });
    expect(JSON.stringify(res.body)).not.toContain("CONTROL_PLANE_SUPABASE");
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 503 and never calls next when control-plane anon/service keys are missing", async () => {
    delete process.env.CONTROL_PLANE_SUPABASE_ANON_KEY;
    delete process.env.CONTROL_PLANE_SUPABASE_SERVICE_KEY;
    const req = { headers: { authorization: "Bearer tok" }, ip: "127.0.0.1" } as unknown as Request;
    const res = makeMockRes();
    const next = vi.fn() as unknown as NextFunction;
    await requireSuperAdmin(req, res as unknown as Response, next);
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: "Control plane is not configured" });
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 500 without leaking internal error when getControlPlaneSupabase throws", async () => {
    delete process.env.CONTROL_PLANE_SUPABASE_SERVICE_KEY;
    const req = { headers: { authorization: "Bearer tok" }, ip: "127.0.0.1" } as unknown as Request;
    const res = makeMockRes();
    const next = vi.fn() as unknown as NextFunction;
    await requireSuperAdmin(req, res as unknown as Response, next);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: "Internal server error" });
    expect(JSON.stringify(res.body)).not.toContain("supabaseKey");
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 403 when token is missing, invalid, or user is not a platform admin", async () => {
    const next = vi.fn() as unknown as NextFunction;
    const r1 = makeMockRes();
    await requireSuperAdmin({ headers: {}, ip: "127.0.0.1" } as unknown as Request, r1 as unknown as Response, next);
    expect(r1.statusCode).toBe(403);

    h.authUser = null;
    h.authError = { message: "bad jwt" };
    const r2 = makeMockRes();
    await requireSuperAdmin({ headers: { authorization: "Bearer bad" }, ip: "127.0.0.1" } as unknown as Request, r2 as unknown as Response, next);
    expect(r2.statusCode).toBe(403);

    h.authUser = { id: "user-1" };
    h.authError = null;
    h.adminRow = null;
    const r3 = makeMockRes();
    await requireSuperAdmin({ headers: { authorization: "Bearer good" }, ip: "127.0.0.1" } as unknown as Request, r3 as unknown as Response, next);
    expect(r3.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("attaches req.superAdmin and calls next() on valid admin session", async () => {
    const req = { headers: { authorization: "Bearer good" }, ip: "127.0.0.1" } as unknown as Request;
    const res = makeMockRes();
    const next = vi.fn() as unknown as NextFunction;
    await requireSuperAdmin(req, res as unknown as Response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.superAdmin).toEqual({ userId: "user-1", sessionId: "sess-1" });
  });

  it("plan-invoices route responds 503 cleanly instead of hanging when control-plane env is missing", async () => {
    delete process.env.CONTROL_PLANE_SUPABASE_URL;
    const app = express();
    app.use(express.json());
    app.use("/api", planInvoicesRouter);
    app.use(errorHandler);
    const server: Server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
      const { port } = server.address() as AddressInfo;
      const resp = await fetch(`http://127.0.0.1:${port}/api/platform/plan-invoices/00000000-0000-0000-0000-000000000001/confirm`, {
        method: "POST",
        headers: { Authorization: "Bearer tok" },
      });
      expect(resp.status).toBe(503);
      expect(await resp.json()).toEqual({ error: "Control plane is not configured" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
