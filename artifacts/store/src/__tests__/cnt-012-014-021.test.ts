// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { Readable } from "node:stream";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  supabaseFromSpy: vi.fn(),
  mockAdmin: null as unknown,
  upsertSpy: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: mocks.supabaseFromSpy }),
}));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminFetch: mocks.adminFetchSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("../../../api-server/src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }) } }),
  getAdminSupabase: () => mocks.mockAdmin,
}));
vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: vi.fn() }));

import AuditPage from "@/pages/admin/AuditPage";
import SettingsPage from "@/pages/admin/SettingsPage";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";
import { jsonBodyLimit } from "../../../api-server/src/middlewares/jsonBodyLimit";
import pagesRouter from "../../../api-server/src/routes/pages";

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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CNT-012, CNT-014 & CNT-021", () => {
  it("CNT-012: AuditPage localizes action labels, links entity ids to admin pages, and expands JSONB changes", async () => {
    const chain = {
      select: () => chain,
      order: () => chain,
      eq: () => chain,
      range: async () => ({
        data: [
          {
            id: "log-1",
            created_at: "2026-12-06T12:00:00Z",
            action: "create_product",
            entity: "stocktake",
            entity_id: "st-99",
            changes: { slug: "widget-x", price: 42 },
            users: { full_name: "Ada" },
          },
        ],
        count: 1,
        error: null,
      }),
    };
    mocks.supabaseFromSpy.mockReturnValue(chain);
    const loc = memoryLocation({ path: "/admin/audit", record: true });
    render(React.createElement(Router, { hook: loc.hook, searchHook: loc.searchHook }, React.createElement(AuditPage)));

    await waitFor(() => expect(screen.getAllByText("Admin.Audit.actions.create_product").length).toBeGreaterThanOrEqual(2));
    const entityLink = screen.getByRole("link", { name: /stocktake/i });
    expect(entityLink.getAttribute("href")).toBe("/admin/stocktakes/st-99/review");
    expect(screen.getByText("Admin.Audit.viewChanges")).toBeTruthy();
    expect(screen.getByText("widget-x")).toBeTruthy();
  });

  it("CNT-014: SettingsPage uploads logo and favicon via multipart FormData and updates previews", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 })));
    mocks.adminFetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: "https://cdn.example.com/logo.png" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: "https://cdn.example.com/fav.png" }), { status: 200 }));

    render(React.createElement(SettingsPage));
    const logoInput = await screen.findByLabelText("Admin.Settings.logoLabel");
    const faviconInput = screen.getByLabelText("Admin.Settings.faviconLabel");

    const logoFile = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    fireEvent.change(logoInput, { target: { files: [logoFile] } });
    await waitFor(() => expect(screen.getByAltText("Admin.Settings.logoLabel").getAttribute("src")).toBe("https://cdn.example.com/logo.png"));

    const favFile = new File([new Uint8Array([4, 5, 6])], "fav.png", { type: "image/png" });
    fireEvent.change(faviconInput, { target: { files: [favFile] } });
    await waitFor(() => expect(screen.getByAltText("Admin.Settings.faviconLabel").getAttribute("src")).toBe("https://cdn.example.com/fav.png"));

    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(1, "/api/site-settings/upload/logo", expect.objectContaining({ method: "POST" }));
    expect(mocks.adminFetchSpy.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(2, "/api/site-settings/upload/favicon", expect.objectContaining({ method: "POST" }));
  });

  it("CNT-021: accepts >100 KB translations on PUT page translations while retaining 100 KB limit globally and 500 KB handler guard", async () => {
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
