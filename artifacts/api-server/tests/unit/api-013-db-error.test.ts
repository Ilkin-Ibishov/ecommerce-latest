import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";
import { mapDbError, sendDbError } from "../../src/lib/db-error";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's session mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
}));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import stocktakesRouter from "../../src/routes/admin/stocktakes";
import suppliersRouter from "../../src/routes/admin/suppliers";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invoke(
  router: unknown,
  method: string,
  routePath: string,
  opts: { params?: Record<string, string>; body?: Record<string, unknown> } = {},
) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === routePath && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`${method} ${routePath} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const logError = vi.fn();
  const req = {
    method: method.toUpperCase(),
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    headers: {},
    log: { info: vi.fn(), warn: vi.fn(), error: logError },
  };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let advanced = false;
    await h.handle(req, res, () => { advanced = true; });
    if (!advanced && !sent) break;
  }
  return { status, body: body as Record<string, unknown>, logError };
}

beforeEach(() => vi.clearAllMocks());

describe("API-013: mapDbError & sendDbError", () => {
  it("maps the duplicate option combination exclusion (23P01) to the app check's code", () => {
    expect(mapDbError({ code: "23P01", message: 'conflicting key value violates exclusion constraint "product_variants_option_signature_excl"' })).toEqual({
      status: 409,
      body: { error: "Another variant already uses this option combination.", code: "variant_option_combo_exists" },
      isInternal: false,
    });
  });

  it("maps standard SQLSTATEs and PostgREST codes without leaking constraint names", () => {
    expect(mapDbError({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" })).toEqual({
      status: 404, body: { error: "not_found" }, isInternal: false,
    });
    const dup = mapDbError({ code: "23505", message: 'duplicate key value violates unique constraint "products_slug_key"' });
    expect(dup).toEqual({ status: 409, body: { error: "conflict" }, isInternal: false });
    expect(JSON.stringify(dup.body)).not.toMatch(/_key|violates/);

    expect(mapDbError({ code: "23503", message: "violates foreign key constraint" })).toEqual({
      status: 409, body: { error: "conflict" }, isInternal: false,
    });
    expect(mapDbError({ code: "23503", message: "fk" }, { fkMessage: "Cannot delete" })).toEqual({
      status: 409, body: { error: "Cannot delete" }, isInternal: false,
    });
    expect(mapDbError({ code: "22P02", message: "invalid input syntax for type uuid" })).toEqual({
      status: 400, body: { error: "invalid_input" }, isInternal: false,
    });
    expect(mapDbError({ code: "23514", message: "new row violates check constraint" })).toEqual({
      status: 400, body: { error: "invalid_input" }, isInternal: false,
    });
  });

  it("preserves ST0xx domain codes and sanitizes unknown DB errors", () => {
    expect(mapDbError({ code: "ST014", message: "ST014: Insufficient stock on variants_pkey" })).toMatchObject({
      status: 409, body: { code: "ST014" }, isInternal: false,
    });
    expect(mapDbError({ code: "ST017", message: "expired" })).toMatchObject({ status: 409, body: { code: "ST017" } });
    expect(mapDbError({ code: "ST019", message: "overpay" })).toMatchObject({ status: 409, body: { code: "ST019" } });
    expect(mapDbError({ code: "ST030", message: "non-tracked" })).toMatchObject({ status: 400, body: { code: "ST030" } });
    expect(mapDbError({ code: "ST052", message: "bad transition" })).toMatchObject({ status: 409, body: { code: "ST052" } });
    expect(mapDbError({ code: "ST053", message: "fee required" })).toMatchObject({ status: 409, body: { code: "ST053" } });

    const unknown = mapDbError({ code: "42703", message: 'column "secret_col" violates "users_email_key"' });
    expect(unknown).toEqual({ status: 500, body: { error: "Internal server error" }, isInternal: true });
  });

  it("sendDbError logs 500 errors via req.log?.error and handles missing req.log", () => {
    const logError = vi.fn();
    let status = 0;
    let jsonBody: unknown;
    const res = { status(c: number) { status = c; return this; }, json(b: unknown) { jsonBody = b; return this; } } as unknown as Response;

    sendDbError({ log: { error: logError } } as unknown as Request, res, { code: "XX000", message: "raw_key violates x" });
    expect(status).toBe(500);
    expect(jsonBody).toEqual({ error: "Internal server error" });
    expect(logError).toHaveBeenCalledTimes(1);

    logError.mockClear();
    sendDbError({} as unknown as Request, res, { code: "23505", message: "products_slug_key" });
    expect(status).toBe(409);
    expect(jsonBody).toEqual({ error: "conflict" });
    expect(logError).not.toHaveBeenCalled();
  });
});

describe("API-013: DELETE /admin/stocktakes/:id & GET /admin/suppliers/:id", () => {
  it("DELETE /admin/stocktakes/:id returns 404 when missing and 409 when posted", async () => {
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    };
    expect((await invoke(stocktakesRouter, "delete", "/admin/stocktakes/:id", { params: { id: "missing" } })).status).toBe(404);

    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "posted" }, error: null }) }) }) }),
    };
    expect((await invoke(stocktakesRouter, "delete", "/admin/stocktakes/:id", { params: { id: "posted-1" } })).status).toBe(409);
  });

  it("GET /admin/suppliers/:id returns 404 when missing and 400 on 22P02 without leaking", async () => {
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    };
    expect((await invoke(suppliersRouter, "get", "/admin/suppliers/:id", { params: { id: "00000000-0000-4000-8000-000000000000" } })).status).toBe(404);

    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } }) }) }) }),
    };
    const bad = await invoke(suppliersRouter, "get", "/admin/suppliers/:id", { params: { id: "not-a-uuid" } });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "invalid_input" });
  });
});
