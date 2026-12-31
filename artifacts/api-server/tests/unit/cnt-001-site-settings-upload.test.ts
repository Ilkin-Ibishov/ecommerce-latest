import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";
import { readJson } from "../helpers/http.js";

// Runs under `pnpm test:unit` (store-unit project, no DB/env required).
const h = vi.hoisted(() => ({
  allowAdmin: false,
  requireAdminCalls: 0,
  reqFileAtAuthCheck: undefined as unknown,
  storageUploadSpy: vi.fn(),
  dbUpdateSpy: vi.fn(),
}));

vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, res: Response, next: NextFunction): void => {
    h.requireAdminCalls += 1;
    h.reqFileAtAuthCheck = (req as Request & { file?: unknown }).file;
    if (!h.allowAdmin) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.user = { id: "00000000-0000-4000-8000-000000000001" };
    req.admin = {} as Request["admin"];
    next();
  },
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { logo_url: null, favicon_url: null }, error: null }),
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: async () => {
          h.dbUpdateSpy(payload);
          return { error: null };
        },
      }),
    }),
    storage: {
      from: () => ({
        upload: async (...args: unknown[]) => {
          h.storageUploadSpy(...args);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://cdn.example.com/storage/v1/object/public/site-assets/${path}` },
        }),
        remove: async () => ({ error: null }),
      }),
    },
  }),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

vi.mock("../../src/lib/audit", () => ({
  writeAudit: vi.fn(),
}));

vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

function createPngBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf.set([8, 2, 0, 0, 0], 24);
  return buf;
}

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const siteSettingsRouter = (await import("../../src/routes/site-settings")).default;

  const app = express();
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
  app.use("/api", siteSettingsRouter);
  // Mirror central errorHandler so any uncaught MulterError would show up as 500
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: "Internal server error" });
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  h.allowAdmin = false;
  h.requireAdminCalls = 0;
  h.reqFileAtAuthCheck = undefined;
  h.storageUploadSpy.mockReset();
  h.dbUpdateSpy.mockReset();
});

async function postFile(endpoint: "/api/site-settings/upload/logo" | "/api/site-settings/upload/favicon", bytes: Uint8Array, filename: string, mime = "image/png") {
  const fd = new FormData();
  fd.append("file", new Blob([Uint8Array.from(bytes)], { type: mime }), filename);
  return fetch(`${baseUrl}${endpoint}`, { method: "POST", body: fd });
}

describe("CNT-001: site-settings logo & favicon upload auth and size limits", () => {
  it("returns 403 before buffering on unauthenticated oversized logo upload", async () => {
    const oversized = new Uint8Array(2 * 1024 * 1024 + 64);
    const res = await postFile("/api/site-settings/upload/logo", oversized, "huge.png");

    expect(res.status).toBe(403);
    expect(h.requireAdminCalls).toBe(1);
    expect(h.reqFileAtAuthCheck).toBeUndefined();
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("returns 403 before buffering on unauthenticated oversized favicon upload", async () => {
    const oversized = new Uint8Array(512 * 1024 + 64);
    const res = await postFile("/api/site-settings/upload/favicon", oversized, "huge.ico");

    expect(res.status).toBe(403);
    expect(h.requireAdminCalls).toBe(1);
    expect(h.reqFileAtAuthCheck).toBeUndefined();
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("returns 413 (not 500) when an admin uploads a logo over 2 MB", async () => {
    h.allowAdmin = true;
    const oversized = new Uint8Array(2 * 1024 * 1024 + 1024);
    const res = await postFile("/api/site-settings/upload/logo", oversized, "logo.png");

    expect(res.status).toBe(413);
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("returns 413 (not 500) when an admin uploads a favicon over 512 KB", async () => {
    h.allowAdmin = true;
    const oversized = new Uint8Array(512 * 1024 + 1024);
    const res = await postFile("/api/site-settings/upload/favicon", oversized, "favicon.png");

    expect(res.status).toBe(413);
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("returns 415 when an admin uploads a non-image payload", async () => {
    h.allowAdmin = true;
    const textBytes = new TextEncoder().encode("not a real image payload");
    const res = await postFile("/api/site-settings/upload/logo", textBytes, "evil.png", "image/png");

    expect(res.status).toBe(415);
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("accepts a valid small PNG logo upload from an admin", async () => {
    h.allowAdmin = true;
    const validPng = createPngBuffer(128, 128);
    const res = await postFile("/api/site-settings/upload/logo", validPng, "logo.png");

    expect(res.status).toBe(200);
    const body = await readJson<{ url: string; path: string }>(res);
    // objects live under <store_id>/
    expect(body.path).toMatch(/^[0-9a-f-]{36}\/logos\/.*\.png$/);
    expect(h.storageUploadSpy).toHaveBeenCalledTimes(1);
    expect(h.dbUpdateSpy).toHaveBeenCalledTimes(1);
  });
});
