/**
 * PATCH /api/site-settings takes the shop window theme (docs/design-notes/storefront-themes.md): only the known
 * theme ids are written. Real router on an ephemeral express app; auth and the database are faked as an admin.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";

const h = vi.hoisted(() => {
  const writes: string[] = [];
  const WRITES = new Set(["insert", "update", "upsert", "delete", "rpc"]);
  const row = { id: "00000000-0000-4000-8000-0000000000aa", allow_negative_stock: false, storefront_theme: "d" };
  // Any query chain resolves to one row; write calls are recorded.
  const chain = (): unknown => new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown) => ok({ data: row, error: null, count: 0 });
      return (..._args: unknown[]) => {
        if (WRITES.has(String(prop))) writes.push(String(prop));
        return chain();
      };
    },
  });
  const db = chain();
  const asAdmin = (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = db;
    req.user = { id: "00000000-0000-4000-8000-000000000001" };
    req.userRole = "admin";
    next();
  };
  return { writes, db, asAdmin };
});

vi.mock("../../src/middlewares/requireAdmin", () => ({ requireAdmin: h.asAdmin }));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/store-db", async (orig) => ({ ...(await orig<object>()), storeDb: () => h.db }));
vi.mock("../../src/lib/supabase", async (orig) => ({ ...(await orig<object>()), getAdminSupabase: () => h.db }));
vi.mock("../../src/lib/control-plane-supabase", () => ({ getControlPlaneSupabase: () => h.db }));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  const router = await import("../../src/routes/site-settings");
  app.use("/api", router.default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000); // cold transform of the router chain exceeds the 30 s default

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => { h.writes.length = 0; });

async function patchSettings(body: unknown) {
  const res = await fetch(`${baseUrl}/api/site-settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("PATCH /site-settings storefront_theme", () => {
  it.each(["d", "bayram"])("%s is accepted and written", async (theme) => {
    const res = await patchSettings({ storefront_theme: theme });
    expect(res.status).toBe(200);
    expect(h.writes).toEqual(["update"]);
  });

  it("an unknown theme is refused with 400 and nothing is written", async () => {
    const res = await patchSettings({ storefront_theme: "neon" });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.details as object)).toEqual(["storefront_theme"]);
    expect(h.writes).toEqual([]);
  });

  it("a non-string theme is refused with 400 and nothing is written", async () => {
    const res = await patchSettings({ storefront_theme: 1 });
    expect(res.status).toBe(400);
    expect(h.writes).toEqual([]);
  });
});
