import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  adminMock: null as unknown,
  anonMock: null as unknown,
  sendWhatsAppOTPSpy: vi.fn(async () => ({ ok: true })),
}));

vi.mock("../../../api-server/src/lib/supabase", () => ({ getAdminSupabase: () => mocks.adminMock, getSupabase: () => mocks.anonMock }));
vi.mock("../../../api-server/src/lib/whatsapp", () => ({ sendWhatsAppOTP: mocks.sendWhatsAppOTPSpy }));

const origNodeEnv = process.env.NODE_ENV;
const origRateBypass = process.env.E2E_DISABLE_AUTH_RATELIMIT;
const origSessionSecret = process.env.SESSION_SECRET;

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }>;
  };
}

function makeMockReqRes(body: unknown, ip: string, path = "") {
  let statusCode = 200;
  let respBody: unknown;
  let sent = false;
  const headers: Record<string, string> = {};
  const req = {
    method: "POST", url: path, originalUrl: path, params: {}, query: {}, body, ip, headers: {},
    app: { get: () => false }, get: () => undefined, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { statusCode = c; return this; },
    json(p: unknown) { respBody = p; sent = true; return this; },
    send(p: unknown) { respBody = p; sent = true; return this; },
    setHeader(k: string, v: string) { headers[k] = v; return this; },
    getHeader(k: string) { return headers[k]; },
  } as unknown as Response;
  return { req, res, getResult: () => ({ status: statusCode, body: (respBody ?? {}) as Record<string, unknown>, sent }) };
}

async function invokeAuth(router: unknown, path: string, body: unknown, ip = "127.0.0.1") {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods.post);
  if (!layer?.route) throw new Error(`POST ${path} missing`);
  const { req, res, getResult } = makeMockReqRes(body, ip, path);
  for (const h of layer.route.stack) {
    if (getResult().sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !getResult().sent) break;
  }
  const { status, body: outBody } = getResult();
  return { status, body: outBody };
}

beforeEach(() => { vi.clearAllMocks(); process.env.NODE_ENV = "development"; process.env.E2E_DISABLE_AUTH_RATELIMIT = "1"; process.env.SESSION_SECRET = "test-session-secret-32-chars-minimum!"; });

afterAll(() => {
  process.env.NODE_ENV = origNodeEnv;
  process.env.E2E_DISABLE_AUTH_RATELIMIT = origRateBypass;
  if (origSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = origSessionSecret;
});

describe("API-009 & SHL-017: OTP validation, atomic limits, and paged auth recovery", () => {
  it("rejects numeric code in POST /auth/otp/verify with 400 and limits parallel requests and guesses", async () => {
    vi.resetModules();
    const { default: authRouter } = await import("../../../api-server/src/routes/auth");
    const otp = await import("../../../api-server/src/lib/otp");
    otp._resetDevOtpStore();

    const badCodeRes = await invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994501112233", code: 123456 });
    expect(badCodeRes.status).toBe(400);

    const reqResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        invokeAuth(authRouter, "/auth/otp/request", { phone: "+994502223344" }),
      ),
    );
    expect(reqResults.filter((r) => r.status === 200)).toHaveLength(1);
    expect(reqResults.filter((r) => r.status === 429)).toHaveLength(9);

    const realCode = otp.devGetLastOTP("00000000-0000-4000-8000-000000000001", "+994502223344")!;
    const wrongCode = realCode === "000000" ? "111111" : "000000";
    const wrongResults = await Promise.all(
      Array.from({ length: 50 }, () =>
        invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994502223344", code: wrongCode }),
      ),
    );
    expect(wrongResults.filter((r) => r.body.reason === "invalid_code")).toHaveLength(5);
    expect(wrongResults.filter((r) => r.body.reason === "max_attempts")).toHaveLength(45);

    const realAfterLock = await invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994502223344", code: realCode });
    expect(realAfterLock.status).toBe(400);
    expect(realAfterLock.body.reason).toBe("max_attempts");
  });

  it("calls consume_otp_attempt and request_otp_code RPCs in production mode", async () => {
    process.env.NODE_ENV = "production";
    vi.resetModules();
    const rpcSpy = vi.fn(async (fn: string) => {
      if (fn === "request_otp_code") return { data: { allowed: true }, error: null };
      if (fn === "consume_otp_attempt") return { data: { valid: false, reason: "max_attempts" }, error: null };
      return { data: null, error: null };
    });
    mocks.adminMock = { rpc: rpcSpy };
    const otp = await import("../../../api-server/src/lib/otp");
    const reqRes = await otp.requestOTP("00000000-0000-4000-8000-000000000001", "+994503334455");
    expect(reqRes.allowed).toBe(true);
    const verRes = await otp.verifyOTP("00000000-0000-4000-8000-000000000001", "+994503334455", "654321");
    expect(verRes).toEqual({ valid: false, reason: "max_attempts" });
    expect(rpcSpy.mock.calls.map((c) => c[0])).toEqual(["request_otp_code", "consume_otp_attempt"]);
  });

  it("SHL-017: recovers auth user on page 2 (>1000 users) and via find_auth_user_id_by_email RPC", async () => {
    vi.resetModules();
    const page1Users = Array.from({ length: 1000 }, (_, i) => ({ id: `u-${i}`, email: `99450000${String(i).padStart(4, "0")}.00000000-0000-4000-8000-000000000001@phoneauth.internal` }));
    const usersTable = {
      select: () => usersTable,
      eq: () => usersTable,
      maybeSingle: async () => ({ data: null, error: null }),
      upsert: async () => ({ error: null }),
    };
    const listUsersSpy = vi.fn(async ({ page }: { page: number }) => ({
      // Server-made users carry their store in app_metadata (S16): only such a user is adopted.
      data: { users: page === 1 ? page1Users : [{ id: "u-page2", email: "994550000001.00000000-0000-4000-8000-000000000001@phoneauth.internal", app_metadata: { store_id: "00000000-0000-4000-8000-000000000001" } }] },
      error: null,
    }));
    mocks.adminMock = {
      from: () => usersTable,
      auth: {
        admin: {
          createUser: async () => ({ data: null, error: { message: "already registered" } }),
          listUsers: listUsersSpy,
          updateUserById: async () => ({ data: {}, error: null }),
          generateLink: async () => ({ data: { properties: { hashed_token: "hash" } }, error: null }),
        },
      },
    };
    mocks.anonMock = {
      auth: { verifyOtp: async () => ({ data: { session: { access_token: "tok", refresh_token: "ref" } }, error: null }) },
    };

    const { default: authRouter } = await import("../../../api-server/src/routes/auth");
    const res = await invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994550000001", code: "999999" });
    expect(res.status).toBe(200);
    expect(listUsersSpy).toHaveBeenCalledTimes(2);
    expect(res.body.access_token).toBe("tok");

    // Also verify direct SQL RPC recovery path skips listUsers when rpc is available
    const rpcSpy = vi.fn(async () => ({ data: "u-rpc-2001", error: null }));
    mocks.adminMock = {
      from: () => usersTable,
      rpc: rpcSpy,
      auth: {
        admin: {
          createUser: async () => ({ data: null, error: { message: "already registered" } }),
          listUsers: vi.fn(() => { throw new Error("listUsers should not be scanned when RPC succeeds"); }),
          updateUserById: async () => ({ data: {}, error: null }),
          generateLink: async () => ({ data: { properties: { hashed_token: "hash" } }, error: null }),
        },
      },
    };
    const rpcRes = await invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994550000001", code: "999999" });
    expect(rpcRes.status).toBe(200);
    expect(rpcSpy).toHaveBeenCalledWith("find_auth_user_id_by_email", { p_email: "994550000001.00000000-0000-4000-8000-000000000001@phoneauth.internal" });
  });

  it("S16 review A2: does not adopt an Auth user someone made through the public sign-up API", async () => {
    vi.resetModules();
    const usersTable = {
      select: () => usersTable,
      eq: () => usersTable,
      maybeSingle: async () => ({ data: null, error: null }),
      upsert: async () => ({ error: null }),
    };
    const generateLink = vi.fn(async () => ({ data: { properties: { hashed_token: "hash" } }, error: null }));
    mocks.adminMock = {
      from: () => usersTable,
      auth: {
        admin: {
          createUser: async () => ({ data: null, error: { message: "already registered" } }),
          // Same address, no app_metadata: made with the anon key, not by the server.
          listUsers: vi.fn(async () => ({
            data: { users: [{ id: "u-self-made", email: "994550000001.00000000-0000-4000-8000-000000000001@phoneauth.internal" }] },
            error: null,
          })),
          updateUserById: async () => ({ data: {}, error: null }),
          generateLink,
        },
      },
    };
    mocks.anonMock = {
      auth: { verifyOtp: async () => ({ data: { session: { access_token: "tok", refresh_token: "ref" } }, error: null }) },
    };
    const { default: authRouter } = await import("../../../api-server/src/routes/auth");
    const res = await invokeAuth(authRouter, "/auth/otp/verify", { phone: "+994550000001", code: "999999" });
    expect(res.status).toBe(500);
    expect(res.body.access_token).toBeUndefined();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("enforces per-phone rate limit across varying client IPs when bypass is off", async () => {
    delete process.env.E2E_DISABLE_AUTH_RATELIMIT;
    vi.resetModules();
    const { authPhoneRateLimit } = await import("../../../api-server/src/middlewares/rateLimits");
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const { req, res, getResult } = makeMockReqRes({ phone: "+994507778899" }, `10.0.0.${i + 1}`);
      await new Promise<void>((resolve) => {
        const origSend = res.send.bind(res);
        res.send = ((p?: unknown) => { resolve(); return origSend(p); }) as Response["send"];
        void Promise.resolve(authPhoneRateLimit(req, res, (() => resolve()) as NextFunction));
      });
      statuses.push(getResult().status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it("S16 A5: scopes per-phone rate limit by store so store B cannot lock out store A or platform", async () => {
    delete process.env.E2E_DISABLE_AUTH_RATELIMIT;
    vi.resetModules();
    const { authPhoneRateLimit } = await import("../../../api-server/src/middlewares/rateLimits");
    const runLimit = async (storeId: string | undefined, ip: string) => {
      const { req, res, getResult } = makeMockReqRes({ phone: "+994508889900" }, ip);
      if (storeId) (req as unknown as { store?: { id: string } }).store = { id: storeId };
      await new Promise<void>((resolve) => {
        const origSend = res.send.bind(res);
        res.send = ((p?: unknown) => { resolve(); return origSend(p); }) as Response["send"];
        void Promise.resolve(authPhoneRateLimit(req, res, (() => resolve()) as NextFunction));
      });
      return getResult().status;
    };

    const STORE_A = "00000000-0000-4000-8000-00000000000a";
    const STORE_B = "00000000-0000-4000-8000-00000000000b";

    // Exhaust Store B's 10 req/min budget for this phone
    for (let i = 0; i < 10; i++) {
      expect(await runLimit(STORE_B, `10.1.0.${i + 1}`)).toBe(200);
    }
    expect(await runLimit(STORE_B, "10.1.0.99")).toBe(429);

    // Store A and platform (no store context) still have full independent budgets for the same phone
    for (let i = 0; i < 10; i++) {
      expect(await runLimit(STORE_A, `10.2.0.${i + 1}`)).toBe(200);
    }
    expect(await runLimit(STORE_A, "10.2.0.99")).toBe(429);
    expect(await runLimit(undefined, "10.3.0.1")).toBe(200);
  });
});
