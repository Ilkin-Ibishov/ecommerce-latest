/**
 * Admin and platform routes reject bad request bodies through the schemas generated from
 * lib/api-spec/openapi.yaml, with a 400 and before any database write.
 * Real routers on an ephemeral express app; auth and the database are faked as an admin.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";

const h = vi.hoisted(() => {
  const writes: string[] = [];
  const WRITES = new Set(["insert", "update", "upsert", "delete", "rpc"]);
  const row = { id: "00000000-0000-4000-8000-0000000000aa", purged: false, shared_store_id: null };
  // Any query chain resolves to one row (so "exists" checks pass); write calls are recorded.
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

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({ requireAdmin: h.asAdmin }));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({ requireStaffOrAdmin: h.asAdmin, ownerOnly: h.asAdmin }));
vi.mock("../../src/middlewares/requireSuperAdmin", () => ({ requireSuperAdmin: h.asAdmin }));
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
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  const routers = await Promise.all([
    import("../../src/routes/inventory"),
    import("../../src/routes/pages"),
    import("../../src/routes/product-images"),
    import("../../src/routes/site-settings"),
    import("../../src/routes/platform/store-domains"),
    import("../../src/routes/platform/offboarding"),
  ]);
  for (const r of routers) app.use("/api", r.default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => { h.writes.length = 0; });

async function send(method: string, path: string, body: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const ID = "00000000-0000-4000-8000-000000000010";

const cases: Array<[string, string, string, unknown]> = [
  ["variant with a string price", "POST", `/admin/products/${ID}/variants`, { price: "10" }],
  ["variant with a 65-character SKU", "POST", `/admin/products/${ID}/variants`, { price: 10, sku: "s".repeat(65) }],
  ["variant with a non-UUID option value", "POST", `/admin/products/${ID}/variants`, { price: 10, option_value_ids: ["x"] }],
  ["variant update with sort_order as text", "PATCH", `/admin/variants/${ID}`, { sort_order: "first" }],
  ["variant update with is_default as text", "PATCH", `/admin/variants/${ID}`, { is_default: "yes" }],
  ["variant update with a negative price", "PATCH", `/admin/variants/${ID}`, { price: -1 }],
  ["stock adjust with an unknown reason", "POST", "/admin/stock/adjust", { variant_id: ID, quantity_delta: 1, reason: "gift" }],
  ["stock adjust with a 501-character note", "POST", "/admin/stock/adjust", { variant_id: ID, quantity_delta: 1, reason: "manual_adjustment", note: "n".repeat(501) }],
  ["stock adjust with a non-UUID variant", "POST", "/admin/stock/adjust", { variant_id: "1", quantity_delta: 1, reason: "manual_adjustment" }],
  ["page with an upper-case slug", "POST", "/admin/pages", { slug: "About-Us" }],
  ["page with published as text", "POST", "/admin/pages", { slug: "about", published: "true" }],
  ["page update with sort_order 1000", "PATCH", `/admin/pages/${ID}`, { sort_order: 1000 }],
  ["page update with a 201-character title", "PATCH", `/admin/pages/${ID}`, { title: "t".repeat(201) }],
  ["translation without a title", "PUT", `/admin/pages/${ID}/translations/az`, { content: "<p>x</p>" }],
  ["translation with a 161-character meta title", "PUT", `/admin/pages/${ID}/translations/az`, { title: "T", meta_title: "m".repeat(161) }],
  ["image from an http URL", "POST", `/admin/products/${ID}/images`, { url: "http://example.com/a.jpg" }],
  ["image from a data URI", "POST", `/admin/products/${ID}/images`, { url: "data:image/png;base64,AAAA" }],
  ["image with an unknown source", "POST", `/admin/products/${ID}/images`, { url: "https://example.com/a.jpg", source: "ftp" }],
  ["image reorder with 6 ids", "PATCH", `/admin/products/${ID}/images/reorder`, { image_ids: Array.from({ length: 6 }, () => ID) }],
  ["image search with a 1-character query", "POST", `/admin/products/${ID}/images/search`, { query: "a" }],
  ["image search with a 201-character query", "POST", `/admin/products/${ID}/images/search`, { query: "q".repeat(201) }],
  ["barcode lookup with letters", "POST", `/admin/products/${ID}/images/barcode`, { barcode: "12345abc" }],
  ["custom domain with a non-UUID store", "POST", "/platform/store-domains", { store_id: "1", hostname: "shop.example.com" }],
  ["custom domain with a 254-character host", "POST", "/platform/store-domains", { store_id: ID, hostname: "h".repeat(254) }],
  ["purge with a numeric confirmation", "POST", `/platform/stores/${ID}/purge`, { confirmation: 42 }],
];

describe("admin and platform routes reject bad bodies before writing", () => {
  it.each(cases)("%s → 400", async (_label, method, path, body) => {
    const res = await send(method, path, body);
    expect(res.status).toBe(400);
    expect(h.writes).toEqual([]);
  });

  it("site settings name the bad fields in details", async () => {
    const res = await send("PATCH", "/site-settings", {
      store_name: { az: "x".repeat(101) },
      logo_url: "javascript:alert(1)",
      contact: { email: "not-an-email", social_links: { instagram: "http://insecure.example" } },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(Object.keys(res.body.details as object).sort()).toEqual([
      "contact.email", "contact.social_links.instagram", "logo_url", "store_name.az",
    ]);
    expect(h.writes).toEqual([]);
  });

  it("the 500 KB translation limit keeps its own message", async () => {
    const res = await send("PUT", `/admin/pages/${ID}/translations/az`, { title: "T", content: "x".repeat(520 * 1024) });
    expect(res.body).toEqual({ error: "Content must not exceed 500 KB" });
  });
});
