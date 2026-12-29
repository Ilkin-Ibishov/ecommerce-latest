import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("../../src/lib/supabase", () => ({ getSupabase: vi.fn(), getAdminSupabase: vi.fn() }));
// The store comes from a header here, so two stores can be told apart.
vi.mock("../../src/lib/store-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/store-scope")>()),
  storeIdOf: (req: Request) => req.headers["x-store-id"] as string,
}));

import * as supabaseLib from "../../src/lib/supabase";
import { requireTeam, teamAccessCache } from "../../src/middlewares/requireTeam";
import { userCache } from "../../src/middlewares/verifyBearerUser";
import { createTtlCache } from "../../src/lib/auth-cache";

const STORE_A = "00000000-0000-4000-8000-00000000000a";
const STORE_B = "00000000-0000-4000-8000-00000000000b";

const getUser = vi.fn();
const rpc = vi.fn();
const access = (role: string) => ({ data: { role, permissions: [] }, error: null });

async function call(method = "GET", store = STORE_A, token = "Bearer t") {
  const res = { statusCode: 0, status(c: number) { res.statusCode = c; return res; }, json: () => res };
  const next = vi.fn();
  const req = { method, headers: { authorization: token, "x-store-id": store }, log: { error: vi.fn() } };
  await requireTeam(req as unknown as Request, res as unknown as Response, next as unknown as NextFunction);
  return { status: res.statusCode, passed: next.mock.calls.length === 1 };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubEnv("AUTH_CACHE_TTL_MS", "30000");
  userCache.clear();
  teamAccessCache.clear();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  rpc.mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue(access("admin")) });
  vi.mocked(supabaseLib.getSupabase).mockReturnValue({ auth: { getUser } } as unknown as ReturnType<typeof supabaseLib.getSupabase>);
  vi.mocked(supabaseLib.getAdminSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("auth cache", () => {
  it("answers a second read from memory", async () => {
    expect((await call()).passed).toBe(true);
    expect((await call()).passed).toBe(true);
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("asks again after 30 s", async () => {
    await call();
    vi.advanceTimersByTime(30_001);
    await call();
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("does not keep a refused session or a refused role", async () => {
    getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "bad jwt", status: 401 } });
    expect((await call()).status).toBe(401);
    rpc.mockReturnValueOnce({ maybeSingle: vi.fn().mockResolvedValue(access("customer")) });
    expect((await call()).status).toBe(403);
    expect((await call()).passed).toBe(true);
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("does not share one store's answer with another", async () => {
    await call("GET", STORE_A);
    await call("GET", STORE_B);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("always checks a write again", async () => {
    await call();
    await call("POST");
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("drops the oldest entry when full", () => {
    const cache = createTtlCache<number>(2);
    cache.set("a", 1, 1000);
    cache.set("b", 2, 1000);
    cache.set("c", 3, 1000);
    expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual([undefined, 2, 3]);
  });
});
