import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const mocks = vi.hoisted(() => ({
  mockDb: null as unknown,
}));

vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => mocks.mockDb,
}));

import sizeGuidesRouter from "../../src/routes/size-guides";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: () => void) => unknown }>;
  };
}

const VALID_CATEGORY_ID = "11111111-1111-4111-8111-111111111111";

async function invokeSizeGuide(categoryId: string, query: Record<string, string> = {}) {
  const stack = (sizeGuidesRouter as unknown as { stack: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/size-guides/:categoryId" && l.route.methods.get);
  if (!layer?.route) throw new Error("GET /size-guides/:categoryId missing");

  let status = 200;
  let body: unknown;
  let sent = false;
  const headers: Record<string, string> = {};

  const req = {
    method: "GET",
    query,
    params: { categoryId },
    headers: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;

  const res = {
    status(c: number) {
      status = c;
      return this;
    },
    json(p: unknown) {
      body = p;
      sent = true;
      return this;
    },
    set(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    vary() {
      return this;
    },
  } as unknown as Response;

  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => {
      nextCalled = true;
    });
    if (!nextCalled && !sent) break;
  }

  return { status, body, headers };
}

beforeEach(() => vi.clearAllMocks());

describe("GET /api/size-guides/:categoryId (#769)", () => {
  it("returns 200 null when the category has no size guide", async () => {
    const maybeSingleSpy = vi.fn(async () => ({ data: null, error: null }));
    mocks.mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: maybeSingleSpy }),
        }),
      }),
    };

    const res = await invokeSizeGuide(VALID_CATEGORY_ID, { locale: "az" });
    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
    expect(maybeSingleSpy).toHaveBeenCalledTimes(1);
    expect(res.headers["cache-control"]).toBe("private, max-age=60");
  });

  it("returns 200 with localized headers when a size guide exists", async () => {
    mocks.mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                category_id: VALID_CATEGORY_ID,
                headers: ["Size", "Chest", "Custom"],
                rows: [["M", "96", "40"]],
                measurement_unit: "cm",
                updated_at: "2026-12-01T00:00:00Z",
              },
              error: null,
            }),
          }),
        }),
      }),
    };

    const res = await invokeSizeGuide(VALID_CATEGORY_ID, { locale: "az" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      category_id: VALID_CATEGORY_ID,
      headers: ["Ölçü", "Sinə", "Custom"],
      rows: [["M", "96", "40"]],
      measurement_unit: "cm",
      updated_at: "2026-12-01T00:00:00Z",
    });
  });

  it("returns 400 when categoryId is not a valid UUID", async () => {
    const fromSpy = vi.fn();
    mocks.mockDb = { from: fromSpy };

    const res = await invokeSizeGuide("not-a-uuid");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid category id" });
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("returns 500 when Supabase returns a database error", async () => {
    mocks.mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: "XX000", message: "db failure" },
            }),
          }),
        }),
      }),
    };

    const res = await invokeSizeGuide(VALID_CATEGORY_ID);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Internal server error" });
  });
});
