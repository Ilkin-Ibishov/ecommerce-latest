import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";

const h = vi.hoisted(() => ({
  allowAdmin: true,
  pageRow: null as Record<string, unknown> | null,
  dbError: null as { message: string; code?: string } | null,
  selectedColumns: "",
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, res: Response, next: NextFunction): void => {
    if (!h.allowAdmin) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.user = { id: "00000000-0000-4000-8000-000000000001" };
    req.admin = {
      from: () => ({
        select: (cols: string) => {
          h.selectedColumns = cols;
          return {
            eq: () => ({
              maybeSingle: async () => ({ data: h.pageRow, error: h.dbError }),
            }),
          };
        },
      }),
    } as unknown as Request["admin"];
    next();
  },
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({}),
}));

vi.mock("../../src/lib/audit", () => ({
  writeAudit: vi.fn(),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const pagesRouter = (await import("../../src/routes/pages")).default;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void> }).log = {
      error: () => {},
      warn: () => {},
      info: () => {},
      debug: () => {},
    };
    next();
  });
  app.use("/api", pagesRouter);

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
  h.allowAdmin = true;
  h.pageRow = null;
  h.dbError = null;
  h.selectedColumns = "";
});

describe("CNT-003: GET /api/admin/pages/:id returns full draft translations", () => {
  it("returns 403 for non-admin requests", async () => {
    h.allowAdmin = false;
    const res = await fetch(`${baseUrl}/api/admin/pages/page-1`);
    expect(res.status).toBe(403);
  });

  it("returns unpublished draft page with full translation content and SEO metadata", async () => {
    h.pageRow = {
      id: "page-1",
      slug: "draft-page",
      is_system: false,
      published: false,
      show_in_header: false,
      show_in_footer: true,
      sort_order: 0,
      page_translations: [
        {
          id: "t1",
          locale: "az",
          title: "Qaralama",
          content: "<p>Draft body</p>",
          meta_title: "SEO Title",
          meta_description: "SEO Desc",
        },
      ],
    };

    const res = await fetch(`${baseUrl}/api/admin/pages/page-1`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as typeof h.pageRow;
    expect(body).toEqual(h.pageRow);
    expect(h.selectedColumns).toContain("content");
    expect(h.selectedColumns).toContain("meta_title");
    expect(h.selectedColumns).toContain("meta_description");
  });

  it("returns 404 when page does not exist", async () => {
    h.pageRow = null;
    const res = await fetch(`${baseUrl}/api/admin/pages/missing-id`);
    expect(res.status).toBe(404);
  });

  it("returns 404 when Postgres reports invalid UUID syntax (22P02)", async () => {
    h.dbError = { message: "invalid input syntax for type uuid", code: "22P02" };
    const res = await fetch(`${baseUrl}/api/admin/pages/not-a-uuid`);
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: string }).toEqual({ error: "Page not found" });
  });

  it("returns 500 on generic database failure", async () => {
    h.dbError = { message: "connection lost", code: "08006" };
    const res = await fetch(`${baseUrl}/api/admin/pages/page-1`);
    expect(res.status).toBe(500);
    expect((await res.json()) as { error: string }).toEqual({ error: "Internal server error" });
  });
});
