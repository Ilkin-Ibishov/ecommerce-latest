import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => ({
  existingAdmins: [] as Array<{ id: string }>,
  createdUserId: "00000000-0000-4000-8000-000000000099",
  roleRpcCalls: [] as Array<Record<string, unknown>>,
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => {
      if (table !== "users") return {};
      return {
        select: () => ({
          eq: () => withStoreEq({
            limit: async () => ({ data: h.existingAdmins, error: null }),
          }),
        }),
        upsert: async () => ({ error: null }),
      };
    },
    auth: {
      admin: {
        createUser: async () => ({ data: { user: { id: h.createdUserId } }, error: null }),
      },
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "set_user_role") {
        h.roleRpcCalls.push(args);
      }
      return { data: null, error: null };
    },
  }),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

let server: Server;
let baseUrl: string;
let savedSecret: string | undefined;

beforeAll(async () => {
  savedSecret = process.env.BOOTSTRAP_SECRET;
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const bootstrapRouter = (await import("../../src/routes/bootstrap")).default;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    (req as unknown as { log: Record<string, () => void> }).log = {
      error: () => {},
      warn: () => {},
      info: () => {},
      debug: () => {},
    };
    next();
  });
  app.use("/api", bootstrapRouter);
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: "Internal server error" });
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (savedSecret === undefined) delete process.env.BOOTSTRAP_SECRET;
  else process.env.BOOTSTRAP_SECRET = savedSecret;
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  h.existingAdmins = [];
  h.roleRpcCalls = [];
  delete process.env.BOOTSTRAP_SECRET;
});

describe("CNT-002: POST /api/bootstrap/admin secret verification", () => {
  it("fails closed with 403 when BOOTSTRAP_SECRET is unset", async () => {
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "+994501234567", name: "Owner", secret: "anything" }),
    });
    expect(res.status).toBe(403);
    expect(h.roleRpcCalls).toHaveLength(0);
  });

  it("rejects wrong secret with 403", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "+994501234567", name: "Owner", secret: "wrong-token" }),
    });
    expect(res.status).toBe(403);
    expect(h.roleRpcCalls).toHaveLength(0);
  });

  it("creates the first admin when body.secret matches BOOTSTRAP_SECRET", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: "+994501234567",
        name: "Owner",
        secret: "expected-bootstrap-token",
      }),
    });
    expect(res.status).toBe(200);
    expect(h.roleRpcCalls).toHaveLength(1);
    expect(h.roleRpcCalls[0]).toMatchObject({ p_role: "admin", p_user: h.createdUserId });
  });

  it("also accepts x-bootstrap-secret header when body.secret is omitted", async () => {
    process.env.BOOTSTRAP_SECRET = "header-bootstrap-token";
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-bootstrap-secret": "header-bootstrap-token",
      },
      body: JSON.stringify({ phone: "+994501234567", name: "Owner" }),
    });
    expect(res.status).toBe(200);
    expect(h.roleRpcCalls).toHaveLength(1);
  });

  it("returns 403 before 400 when secret is wrong even with an invalid body schema", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: 12345, name: { invalid: true }, secret: "wrong-token" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: string }).toEqual({ error: "Forbidden" });
    expect(h.roleRpcCalls).toHaveLength(0);
  });

  it("returns 403 bootstrap_disabled when an admin already exists", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    h.existingAdmins = [{ id: "existing-admin-1" }];
    const res = await fetch(`${baseUrl}/api/bootstrap/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: "+994501234567",
        name: "Owner",
        secret: "expected-bootstrap-token",
      }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: string }).toEqual({ error: "bootstrap_disabled" });
    expect(h.roleRpcCalls).toHaveLength(0);
  });
});

describe("S16 A6: GET /api/bootstrap/status secret verification", () => {
  it("fails closed with 403 when BOOTSTRAP_SECRET is unset even if a header is sent", async () => {
    const res = await fetch(`${baseUrl}/api/bootstrap/status`, {
      headers: { "x-bootstrap-secret": "anything" },
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: string }).toEqual({ error: "Forbidden" });
  });

  it("rejects missing or wrong x-bootstrap-secret header with 403", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    const missing = await fetch(`${baseUrl}/api/bootstrap/status`);
    expect(missing.status).toBe(403);

    const wrong = await fetch(`${baseUrl}/api/bootstrap/status`, {
      headers: { "x-bootstrap-secret": "wrong-token" },
    });
    expect(wrong.status).toBe(403);
  });

  it("returns availability when x-bootstrap-secret matches BOOTSTRAP_SECRET", async () => {
    process.env.BOOTSTRAP_SECRET = "expected-bootstrap-token";
    const availableRes = await fetch(`${baseUrl}/api/bootstrap/status`, {
      headers: { "x-bootstrap-secret": "expected-bootstrap-token" },
    });
    expect(availableRes.status).toBe(200);
    expect((await availableRes.json()) as { available: boolean }).toEqual({ available: true });

    h.existingAdmins = [{ id: "existing-admin-1" }];
    const takenRes = await fetch(`${baseUrl}/api/bootstrap/status`, {
      headers: { "x-bootstrap-secret": "expected-bootstrap-token" },
    });
    expect(takenRes.status).toBe(200);
    expect((await takenRes.json()) as { available: boolean }).toEqual({ available: false });
  });
});
