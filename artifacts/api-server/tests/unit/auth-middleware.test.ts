import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

// Mock the Supabase lib that both middlewares depend on.
// - requireAdmin.ts imports `getSupabase` and `getAdminSupabase` from ../lib/supabase
// - requireUser.ts imports `getSupabase` from ../lib/supabase
// The mock path resolves to the same module the middleware sources import.
vi.mock("../../src/lib/supabase", () => ({
  getSupabase: vi.fn(),
  getAdminSupabase: vi.fn(),
}));

import * as supabaseLib from "../../src/lib/supabase";
import { requireAdmin } from "../../src/middlewares/requireAdmin";
import { requireUser } from "../../src/middlewares/requireUser";

const mockedGetSupabase = vi.mocked(supabaseLib.getSupabase);
const mockedGetAdminSupabase = vi.mocked(supabaseLib.getAdminSupabase);

// --- Fake req/res/next factories -------------------------------------------

/** Express's Response plus the body the fake json() records; statusCode is Response's own field. */
type FakeRes = Response & { body?: unknown };

function createReq(headers: Record<string, string> = {}): Request {
  return { headers } as unknown as Request;
}

function createRes(): FakeRes {
  const res = {} as FakeRes;
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  }) as unknown as Response["status"];
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  }) as unknown as Response["json"];
  return res;
}

function createNext(): NextFunction {
  return vi.fn() as unknown as NextFunction;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("requireAdmin middleware (R3.7, SHL-007)", () => {
  function mockAdminAuth(user: unknown, role: string | null = null) {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: user ? { claims: { sub: (user as { id: string }).id } } : null, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const fakeAdminClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          // Chainable: the store scope adds .eq("store_id", ...) to the lookup.
          eq: vi.fn(function chain(): Record<string, unknown> {
            return {
              eq: vi.fn(chain),
              single: vi.fn().mockResolvedValue({
                data: role ? { role } : null,
                error: null,
              }),
            };
          }),
        })),
      })),
    };
    mockedGetAdminSupabase.mockReturnValueOnce(
      fakeAdminClient as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>,
    );
    return fakeAdminClient;
  }

  it("valid admin credential: attaches req.user + req.admin and calls next()", async () => {
    const fakeUser = { id: "admin-1" };
    const fakeAdminClient = mockAdminAuth(fakeUser, "admin");

    const req = createReq({ authorization: "Bearer valid-admin-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toEqual(fakeUser);
    // req.admin is the store-scoped handle; the service client behind it is the one the lib returned.
    expect(req.admin).toBeDefined();
    expect(req.admin?.raw).toBe(fakeAdminClient);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("valid customer token (non-admin role): responds 403 { error: 'owner_only' } (#538 S38) and does not call next()", async () => {
    mockAdminAuth({ id: "customer-1" }, "customer");

    const req = createReq({ authorization: "Bearer customer-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "owner_only" });
    expect(next).not.toHaveBeenCalled();
  });

  it("invalid/expired token (no user resolved): responds 401 { error: 'Invalid token' } and does not call next()", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const req = createReq({ authorization: "Bearer expired-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid token" });
    expect(next).not.toHaveBeenCalled();
  });

  it("claims without sub: responds 401 { error: 'Invalid token' } and does not call next()", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: { claims: {} }, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const req = createReq({ authorization: "Bearer token-without-sub" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid token" });
    expect(next).not.toHaveBeenCalled();
  });

  it("missing credential (no Authorization header): responds 401 { error: 'Unauthorized' } and does not call next()", async () => {
    const req = createReq({});
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
    expect(mockedGetSupabase).not.toHaveBeenCalled();
  });

  it("empty Bearer token ('Bearer '): responds 401 { error: 'Unauthorized' } and does not call next()", async () => {
    const req = createReq({ authorization: "Bearer " });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
    expect(mockedGetSupabase).not.toHaveBeenCalled();
  });

  it("profile query DB error (non-PGRST116): responds 500 { error: 'Internal server error' } instead of 403", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: { claims: { sub: "admin-1" } }, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    mockedGetAdminSupabase.mockReturnValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(function chain(): Record<string, unknown> {
            return {
              eq: vi.fn(chain), // the store scope adds .eq("store_id", ...)
              single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: "08006", message: "connection failure" },
            }),
            };
          }),
        })),
      })),
    } as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>);

    const req = createReq({ authorization: "Bearer valid-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Internal server error" });
    expect(next).not.toHaveBeenCalled();
  });

  it("missing profile row (PGRST116): responds 403 { error: 'owner_only' } (#538 S38) and does not call next()", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: { claims: { sub: "user-no-row" } }, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    mockedGetAdminSupabase.mockReturnValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(function chain(): Record<string, unknown> {
            return {
              eq: vi.fn(chain), // the store scope adds .eq("store_id", ...)
              single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" },
            }),
            };
          }),
        })),
      })),
    } as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>);

    const req = createReq({ authorization: "Bearer valid-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "owner_only" });
    expect(next).not.toHaveBeenCalled();
  });

  it("transient auth service 5xx error: responds 500 instead of 401 so active sessions are not signed out", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({
          data: null,
          error: { name: "AuthRetryableFetchError", status: 503, message: "upstream timeout" },
        }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const req = createReq({ authorization: "Bearer valid-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Internal server error" });
    expect(next).not.toHaveBeenCalled();
  });

  it("authError with status === 0 or status === undefined (e.g. AuthUnknownError): responds 500 instead of 401", async () => {
    for (const err of [
      { name: "AuthUnknownError", message: "network aborted" },
      { name: "AuthRetryableFetchError", status: 0, message: "connection reset" },
    ]) {
      mockedGetSupabase.mockReturnValueOnce({
        auth: {
          getClaims: vi.fn().mockResolvedValue({ data: null, error: err }),
        },
      } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

      const req = createReq({ authorization: "Bearer valid-token" });
      const res = createRes();
      const next = createNext();

      await requireAdmin(req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Internal server error" });
      expect(next).not.toHaveBeenCalled();
    }
  });

  it("expired token (getClaims throws a plain Error): responds 401, not 500", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockRejectedValue(new Error("JWT has expired")),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const req = createReq({ authorization: "Bearer expired-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid token" });
    expect(next).not.toHaveBeenCalled();
  });

  it("authError with explicit 401 AuthApiError: responds 401 { error: 'Invalid token' }", async () => {
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({
          data: null,
          error: { name: "AuthApiError", status: 401, message: "JWT expired" },
        }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);

    const req = createReq({ authorization: "Bearer expired-token" });
    const res = createRes();
    const next = createNext();

    await requireAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid token" });
    expect(next).not.toHaveBeenCalled();
  });
});

describe("requireUser middleware (R3.7)", () => {
  function mockGetUser(user: unknown) {
    // requireUser also looks the user up in the request's store.
    mockedGetAdminSupabase.mockReturnValue({
      from: () => ({
        select: () => {
          const q: Record<string, unknown> = { maybeSingle: async () => ({ data: user ? { id: (user as { id: string }).id } : null, error: null }) };
          q.eq = () => q;
          return q;
        },
      }),
    } as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>);
    mockedGetSupabase.mockReturnValueOnce({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: user ? { claims: { sub: (user as { id: string }).id } } : null, error: null }),
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabase>);
  }

  it("valid user token: attaches req.authUser = { id } and calls next()", async () => {
    mockGetUser({ id: "user-42" });

    const req = createReq({ authorization: "Bearer valid-user-token" });
    const res = createRes();
    const next = createNext();

    await requireUser(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.authUser).toEqual({ id: "user-42" });
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("invalid/expired token (no user resolved): responds 401 { error: 'Unauthorized' } and does not call next()", async () => {
    mockGetUser(null);

    const req = createReq({ authorization: "Bearer expired-or-bad-token" });
    const res = createRes();
    const next = createNext();

    await requireUser(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("missing credential (no Authorization header): responds 401 { error: 'Unauthorized' } and does not call next()", async () => {
    const req = createReq({});
    const res = createRes();
    const next = createNext();

    await requireUser(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
    // Short-circuits before touching Supabase auth.
    expect(mockedGetSupabase).not.toHaveBeenCalled();
  });
});
