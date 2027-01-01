import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";

const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SUPA_URL = "https://proj.supabase.co";
const R2_URL = "https://media.example.test";

const h = vi.hoisted(() => {
  const writes: string[] = [];
  const WRITES = new Set(["insert", "update", "upsert", "delete", "rpc"]);
  const row = { id: "00000000-0000-4000-8000-0000000000aa", logo_url: null, favicon_url: null };
  const chain = (): unknown =>
    new Proxy(function () {}, {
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
    req.store = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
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

const ENV_KEYS = ["SUPABASE_URL", "VITE_SUPABASE_URL", "R2_PUBLIC_URL", "NODE_ENV", "RAILWAY_ENVIRONMENT"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void> }).log = {
      error: () => {},
      warn: () => {},
      info: () => {},
      debug: () => {},
    };
    next();
  });
  const router = await import("../../src/routes/site-settings");
  app.use("/api", router.default);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.writes.length = 0;
  process.env.SUPABASE_URL = SUPA_URL;
  delete process.env.VITE_SUPABASE_URL;
  process.env.R2_PUBLIC_URL = R2_URL;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

async function patchSettings(body: unknown) {
  const res = await fetch(`${baseUrl}/api/site-settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("PATCH /api/site-settings logo_url and favicon_url validation (#738)", () => {
  it("accepts null to clear logo_url and favicon_url", async () => {
    const res = await patchSettings({ logo_url: null, favicon_url: null });
    expect(res.status).toBe(200);
    expect(h.writes).toEqual(["update"]);
  });

  it("accepts owned Supabase and R2 storage URLs for the store", async () => {
    const res = await patchSettings({
      logo_url: `${SUPA_URL}/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`,
      favicon_url: `${R2_URL}/${STORE_A}/favicons/1.png`,
    });
    expect(res.status).toBe(200);
    expect(h.writes).toEqual(["update"]);
  });

  it.each([
    ["external URL", "https://evil.example/logo.png"],
    ["spoofed-origin storage path", `https://evil.example/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`],
    ["http:// URL", `http://proj.supabase.co/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`],
    ["cross-store Supabase URL", `${SUPA_URL}/storage/v1/object/public/site-assets/${STORE_B}/logos/1.png`],
    ["cross-store R2 URL", `${R2_URL}/${STORE_B}/logos/1.png`],
    ["relative path", "/logos/1.png"],
    ["wsrv.nl filename with query-string SSRF", `${SUPA_URL}/storage/v1/object/public/site-assets/${STORE_A}/wsrv.nl.png?url=http://169.254.169.254/latest/meta-data/`],
    ["local http://127.0.0.1 when SUPABASE_URL is https", `http://127.0.0.1:54321/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`],
  ])("rejects %s for logo_url and favicon_url with 400 and field details", async (_label, badUrl) => {
    const res = await patchSettings({ logo_url: badUrl, favicon_url: badUrl });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(Object.keys(res.body.details as object).sort()).toEqual(["favicon_url", "logo_url"]);
    expect(h.writes).toEqual([]);
  });

  it("allows local http://127.0.0.1:54321 only outside production when SUPABASE_URL matches it", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.RAILWAY_ENVIRONMENT;
    process.env.SUPABASE_URL = "http://127.0.0.1:54321";
    const localUrl = `http://127.0.0.1:54321/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`;

    const devRes = await patchSettings({ logo_url: localUrl });
    expect(devRes.status).toBe(200);
    expect(h.writes).toEqual(["update"]);

    h.writes.length = 0;
    process.env.NODE_ENV = "production";
    const prodRes = await patchSettings({ logo_url: localUrl });
    expect(prodRes.status).toBe(400);
    expect(Object.keys(prodRes.body.details as object)).toEqual(["logo_url"]);
    expect(h.writes).toEqual([]);
  });
});
