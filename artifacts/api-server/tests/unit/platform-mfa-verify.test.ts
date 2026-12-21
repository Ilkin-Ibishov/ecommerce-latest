import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => ({
  challengeError: null as { message: string } | null,
  adminUpdateError: null as { message: string } | null,
  sessionUpdateError: null as { message: string } | null,
  adminUpdates: [] as Array<{ table: string; values: Record<string, unknown>; eqCol: string; eqVal: unknown }>,
}));

vi.mock("../../src/middlewares/requireSuperAdmin", () => ({
  requireSuperAdmin: (req: Request, _res: Response, next: NextFunction) => {
    req.superAdmin = { userId: "admin-1", sessionId: "sess-1" };
    next();
  },
}));

vi.mock("../../src/lib/env", () => ({
  resolveControlPlaneEnv: () => ({ url: "https://cp.example.supabase.co" }),
}));

vi.mock("../../src/lib/config", () => ({
  config: { controlPlaneAnonKey: "anon-key" },
}));

vi.mock("../../src/lib/platform/audit", () => ({
  writePlatformAudit: () => {},
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      mfa: {
        challengeAndVerify: async () =>
          h.challengeError ? { data: null, error: h.challengeError } : { data: { verified: true }, error: null },
      },
    },
  }),
}));

vi.mock("../../src/lib/control-plane-supabase", () => ({
  CONTROL_PLANE_SCHEMA: "control_plane",
  getControlPlaneSupabase: () => ({
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: async (eqCol: string, eqVal: unknown) => {
          h.adminUpdates.push({ table, values, eqCol, eqVal });
          if (table === "platform_admins") return { error: h.adminUpdateError };
          if (table === "control_plane_sessions") return { error: h.sessionUpdateError };
          return { error: null };
        },
      }),
    }),
  }),
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(import.meta.url);
  const express = apiRequire("express") as typeof import("express");
  const platformAuthRouter = (await import("../../src/routes/platform/auth")).default;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void> }).log = {
      error: () => {}, warn: () => {}, info: () => {}, debug: () => {},
    };
    next();
  });
  app.use("/api", platformAuthRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.challengeError = null;
  h.adminUpdateError = null;
  h.sessionUpdateError = null;
  h.adminUpdates = [];
});

describe("POST /api/platform/auth/mfa/verify", () => {
  it("enables MFA on platform_admins and marks the active session mfa_verified = true", async () => {
    const res = await fetch(`${baseUrl}/api/platform/auth/mfa/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
      body: JSON.stringify({ factor_id: "f-1", code: "123456" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { verified: true } });
    expect(h.adminUpdates).toHaveLength(2);
    expect(h.adminUpdates[0]).toEqual({
      table: "platform_admins", values: { mfa_enabled: true }, eqCol: "user_id", eqVal: "admin-1",
    });
    expect(h.adminUpdates[1]).toMatchObject({
      table: "control_plane_sessions", values: { mfa_verified: true }, eqCol: "id", eqVal: "sess-1",
    });
  });

  it("returns 500 when updating control_plane_sessions.mfa_verified fails", async () => {
    h.sessionUpdateError = { message: "db error" };
    const res = await fetch(`${baseUrl}/api/platform/auth/mfa/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
      body: JSON.stringify({ factor_id: "f-1", code: "123456" }),
    });
    expect(res.status).toBe(500);
  });
});
