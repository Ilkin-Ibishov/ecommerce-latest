import { describe, it, expect, vi, beforeEach } from "vitest";
import { Readable } from "node:stream";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "admin-1" } }, error: null }) } }),
  getAdminSupabase: () => mocks.mockAdmin,
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));

import { jsonBodyLimit } from "../../src/middlewares/jsonBodyLimit";
import pagesRouter from "../../src/routes/pages";

async function runJsonBodyLimit(method: string, path: string, payloadObj: unknown) {
  const raw = JSON.stringify(payloadObj);
  const stream = Readable.from([Buffer.from(raw, "utf-8")]) as unknown as Record<string, unknown>;
  stream.method = method;
  stream.path = path;
  stream.headers = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(raw, "utf-8")),
  };
  let nextErr: unknown = null;
  await new Promise<void>((resolve) => {
    jsonBodyLimit(stream as never, {} as never, (err?: unknown) => {
      nextErr = err ?? null;
      resolve();
    });
  });
  return { err: nextErr as { status?: number; type?: string } | null, body: stream.body };
}

async function invokePutPageTranslation(id: string, locale: string, body: unknown) {
  const stack = (pagesRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/pages/:id/translations/:locale" && l.route.methods.put);
  if (!layer?.route) throw new Error("PUT translation route missing");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: "PUT", params: { id, locale }, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { respBody = b; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let next = false;
    await h.handle(req, res, () => { next = true; });
    if (!next && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => vi.clearAllMocks());

describe("CNT-021: pages translation body limit", () => {
  it("accepts >100 KB translations on PUT page translations while retaining 100 KB limit globally and 500 KB handler guard", async () => {
    const content150kb = "<p>" + "x".repeat(150 * 1024) + "</p>";
    const allowed = await runJsonBodyLimit("PUT", "/api/admin/pages/p-1/translations/az", { title: "Rich Page", content: content150kb });
    expect(allowed.err).toBeNull();
    expect((allowed.body as { title: string }).title).toBe("Rich Page");

    const rejectedOtherRoute = await runJsonBodyLimit("POST", "/api/admin/pages", { title: "Big", content: content150kb });
    expect(rejectedOtherRoute.err?.status).toBe(413);

    mocks.mockAdmin = {
      from: (t: string) => {
        if (t === "pages") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }), update: () => ({ eq: async () => ({ error: null }) }) };
        if (t === "page_translations") return { upsert: () => ({ select: () => ({ single: async () => ({ data: { id: "pt-1" }, error: null }) }) }) };
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    const r200 = await invokePutPageTranslation("p-1", "az", { title: "Rich Page", content: content150kb });
    expect(r200.status).toBe(200);

    const content520kb = "<p>" + "y".repeat(520 * 1024) + "</p>";
    const r400 = await invokePutPageTranslation("p-1", "az", { title: "Too Big", content: content520kb });
    expect(r400.status).toBe(400);
    expect(r400.body).toEqual({ error: "Content must not exceed 500 KB" });
  });
});
