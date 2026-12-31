import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => ({
  allowAdmin: false,
  requireAdminCalls: 0,
  reqFileAtAuthCheck: undefined as unknown,
  storageUploadSpy: vi.fn(),
  dbInsertSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, res: Response, next: NextFunction): void => {
    h.requireAdminCalls += 1;
    h.reqFileAtAuthCheck = (req as Request & { file?: unknown }).file;
    if (!h.allowAdmin) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.user = { id: "00000000-0000-4000-8000-000000000001" };
    req.admin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({ data: { id: "prod-1" }, error: null }),
              }),
            }),
          };
        }
        if (table === "product_images") {
          return {
            select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) {
                return { eq: async () => ({ count: 0, error: null }) };
              }
              return {
                eq: () => ({
                  order: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              };
            },
            insert: (payload: unknown) => {
              h.dbInsertSpy(payload);
              return {
                select: () => ({
                  single: async () => ({ data: { id: "img-1", url: "https://cdn.example.com/p.png" }, error: null }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as Request["admin"];
    next();
  },
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    storage: {
      from: () => ({
        upload: async (...args: unknown[]) => {
          h.storageUploadSpy(...args);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://cdn.example.com/storage/v1/object/public/product-images/${path}` },
        }),
      }),
    },
  }),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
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
  const productImagesRouter = (await import("../../src/routes/product-images")).default;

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
  app.use("/api", productImagesRouter);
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
  h.dbInsertSpy.mockReset();
});

async function postImage(bytes: Uint8Array, filename = "photo.png") {
  const fd = new FormData();
  fd.append("file", new Blob([Uint8Array.from(bytes)], { type: "image/png" }), filename);
  return fetch(`${baseUrl}/api/admin/products/prod-1/images/upload`, { method: "POST", body: fd });
}

describe("CAT-024: product image upload checks admin auth before multipart buffering", () => {
  it("returns 403 before buffering on unauthenticated >5 MB multipart upload", async () => {
    const oversized = new Uint8Array(5 * 1024 * 1024 + 1024);
    const res = await postImage(oversized, "huge.png");

    expect(res.status).toBe(403);
    expect(h.requireAdminCalls).toBe(1);
    expect(h.reqFileAtAuthCheck).toBeUndefined();
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("returns 413 (not 500) when an admin uploads an image over 5 MB", async () => {
    h.allowAdmin = true;
    const oversized = new Uint8Array(5 * 1024 * 1024 + 1024);
    const res = await postImage(oversized, "huge.png");

    expect(res.status).toBe(413);
    expect(h.storageUploadSpy).not.toHaveBeenCalled();
  });

  it("uploads valid small PNG when authenticated as admin", async () => {
    h.allowAdmin = true;
    const res = await postImage(createPngBuffer(120, 120), "valid.png");

    expect(res.status).toBe(201);
    expect(h.storageUploadSpy).toHaveBeenCalledTimes(1);
    expect(h.dbInsertSpy).toHaveBeenCalledTimes(1);
  });
});
