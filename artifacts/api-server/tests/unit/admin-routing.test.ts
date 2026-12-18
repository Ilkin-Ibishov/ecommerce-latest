import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

/**
 * Request-level routing test for the admin API (audit L5, issue #183).
 *
 * Sends real HTTP requests through the aggregated admin router and records
 * which route definition handled each one (`req.route.path`). It proves a
 * literal path such as `/admin/products/bulk-flag` is not shadowed by a
 * `:id` route, without depending on registration order or router internals.
 * No database is touched: the platform gate is stubbed and the per-route auth
 * middleware answers 401 before any handler runs.
 */
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import adminRouter from "../../src/routes/admin/index";

let server: Server;
let base = "";
const handledBy = new Map<string, string>();

beforeAll(async () => {
  const app = express();
  app.use((req, res, next) => {
    res.on("finish", () => {
      handledBy.set(`${req.method} ${req.originalUrl}`, String(req.route?.path ?? "none"));
    });
    next();
  });
  app.use(adminRouter);
  server = app.listen(0);
  await new Promise<void>((r) => server.once("listening", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function routeFor(method: string, path: string): Promise<string> {
  await fetch(base + path, { method });
  return handledBy.get(`${method} ${path}`) ?? "unhandled";
}

describe("admin routing: literal paths are not shadowed by :id routes", () => {
  const cases: Array<[string, string, string]> = [
    ["PATCH", "/admin/products/bulk-flag", "/admin/products/bulk-flag"],
    ["DELETE", "/admin/products/bulk", "/admin/products/bulk"],
    ["PATCH", "/admin/products/42", "/admin/products/:id"],
    ["PATCH", "/admin/products/42/stock", "/admin/products/:id/stock"],
    ["GET", "/admin/orders/export", "/admin/orders/export"],
    ["GET", "/admin/orders/aged-holds", "/admin/orders/aged-holds"],
    ["PATCH", "/admin/orders/7/status", "/admin/orders/:id/status"],
    ["PATCH", "/admin/brands/reorder", "/admin/brands/reorder"],
    ["PATCH", "/admin/brands/3", "/admin/brands/:id"],
    ["GET", "/admin/reservations/aged", "/admin/reservations/aged"],
    ["GET", "/admin/stocktakes/5/variance", "/admin/stocktakes/:id/variance"],
  ];
  it.each(cases)("%s %s reaches %s", async (method, path, expected) => {
    expect(await routeFor(method, path)).toBe(expected);
  });
});
